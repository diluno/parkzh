#!/usr/bin/env python3
"""Build public/data/blue.json: every blue-zone street parking space in the city
of Zurich as [lon, lat, max_minutes, plz].

Sources
- Parking spaces: Stadt Zürich OGD "Öffentlich zugängliche Strassenparkplätze"
  https://data.stadt-zuerich.ch/dataset/geo_oeffentlich_zugaengliche_strassenparkplaetze_ogd
  (data as of end of 2021, no longer updated by the city)
- Postcode areas: swisstopo "Amtliches Ortschaftenverzeichnis" (PLZ polygons, LV95)
  https://data.geo.admin.ch/browser/index.html#/collections/ch.swisstopo-vd.ortschaftenverzeichnis_plz

No third-party packages: the shapefile is read with struct, the WGS84 → LV95
conversion uses swisstopo's approximate formulas (about 1 m accuracy).
"""
import io
import json
import pathlib
import struct
import urllib.request
import zipfile

WFS = (
    "https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Oeffentlich_zugaengliche_Strassenparkplaetze_OGD"
    "?SERVICE=WFS&VERSION=1.1.0&REQUEST=GetFeature&TYPENAME=view_pp_ogd"
    "&OUTPUTFORMAT=application/vnd.geo%2Bjson&SRSNAME=EPSG:4326"
)
PLZ_ZIP = (
    "https://data.geo.admin.ch/ch.swisstopo-vd.ortschaftenverzeichnis_plz/"
    "ortschaftenverzeichnis_plz/ortschaftenverzeichnis_plz_2056.shp.zip"
)
OUT = pathlib.Path(__file__).resolve().parent.parent / "public" / "data" / "blue.json"


def fetch(url):
    with urllib.request.urlopen(url, timeout=300) as r:
        return r.read()


def wgs84_to_lv95(lon, lat):
    p = (lat * 3600 - 169028.66) / 10000
    l = (lon * 3600 - 26782.5) / 10000
    e = 2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l ** 3
    n = 1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3
    return e, n


def read_dbf(data):
    n_rec, header_len, rec_len = struct.unpack("<IHH", data[4:12])
    fields, pos = [], 32
    while data[pos] != 0x0D:
        name = data[pos:pos + 11].split(b"\0")[0].decode()
        fields.append((name, data[pos + 16]))
        pos += 32
    rows = []
    for i in range(n_rec):
        rec = data[header_len + i * rec_len: header_len + (i + 1) * rec_len]
        row, off = {}, 1
        for name, length in fields:
            row[name] = rec[off:off + length].decode("utf-8", "replace").strip()
            off += length
        rows.append(row)
    return rows


def read_polygons(data):
    """Return a list of (bbox, rings) for each record of a polygon shapefile."""
    shapes, pos = [], 100
    while pos < len(data):
        _, length = struct.unpack(">II", data[pos:pos + 8])
        rec = data[pos + 8: pos + 8 + length * 2]
        pos += 8 + length * 2
        if struct.unpack("<i", rec[:4])[0] == 0:
            shapes.append(((0, 0, 0, 0), []))
            continue
        bbox = struct.unpack("<4d", rec[4:36])
        n_parts, n_points = struct.unpack("<ii", rec[36:44])
        parts = list(struct.unpack(f"<{n_parts}i", rec[44:44 + 4 * n_parts])) + [n_points]
        pts_off = 44 + 4 * n_parts
        pts = struct.unpack(f"<{2 * n_points}d", rec[pts_off:pts_off + 16 * n_points])
        rings = [
            [(pts[2 * k], pts[2 * k + 1]) for k in range(parts[i], parts[i + 1])]
            for i in range(n_parts)
        ]
        shapes.append((bbox, rings))
    return shapes


def inside(x, y, rings):
    """Even-odd rule over all rings, so holes are handled."""
    c = False
    for ring in rings:
        j = len(ring) - 1
        for i in range(len(ring)):
            xi, yi = ring[i]
            xj, yj = ring[j]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                c = not c
            j = i
    return c


def load_plz_areas():
    z = zipfile.ZipFile(io.BytesIO(fetch(PLZ_ZIP)))
    name = next(n for n in z.namelist() if n.endswith("_ZIP.shp"))
    shapes = read_polygons(z.read(name))
    rows = read_dbf(z.read(name[:-4] + ".dbf"))
    plz_field = next(k for k in rows[0] if k.upper() in ("ZIP4", "PLZ", "PLZ4"))
    # only areas around the city of Zurich (LV95 bbox, generous)
    areas = []
    for (bbox, rings), row in zip(shapes, rows):
        if bbox[2] < 2670000 or bbox[0] > 2695000 or bbox[3] < 1238000 or bbox[1] > 1260000:
            continue
        areas.append((bbox, rings, int(row[plz_field])))
    return areas


def plz_for(lon, lat, areas):
    x, y = wgs84_to_lv95(lon, lat)
    for (x0, y0, x1, y1), rings, plz in areas:
        if x0 <= x <= x1 and y0 <= y <= y1 and inside(x, y, rings):
            return plz
    return 0


def main():
    areas = load_plz_areas()
    data = json.loads(fetch(WFS))
    spots, missing = [], 0
    for f in data["features"]:
        p = f["properties"]
        if p.get("art") != "Blaue Zone":
            continue
        lon, lat = f["geometry"]["coordinates"][:2]
        minutes = int(p["parkdauer"]) if p.get("parkdauer") else 0
        plz = plz_for(lon, lat, areas)
        missing += plz == 0
        spots.append([round(lon, 5), round(lat, 5), minutes, plz])
    spots.sort()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(
        {"source": "Stadt Zürich OGD (end of 2021); PLZ: swisstopo Ortschaftenverzeichnis", "spots": spots},
        separators=(",", ":"),
    ))
    counts = {}
    for s in spots:
        counts[s[3]] = counts.get(s[3], 0) + 1
    print(f"{len(spots)} blue-zone spaces -> {OUT} ({missing} without PLZ)")
    print(" ".join(f"{k}:{v}" for k, v in sorted(counts.items())))


if __name__ == "__main__":
    main()
