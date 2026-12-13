#!/usr/bin/env python3
"""Download Zurich's public street parking (Stadt Zürich OGD) and write the
blue-zone spaces to public/data/blue.json as a compact list of [lon, lat, minutes].

Source: https://data.stadt-zuerich.ch/dataset/geo_oeffentlich_zugaengliche_strassenparkplaetze_ogd
(data as of end of 2021, no longer updated by the city).
"""
import json
import pathlib
import urllib.request

WFS = (
    "https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Oeffentlich_zugaengliche_Strassenparkplaetze_OGD"
    "?SERVICE=WFS&VERSION=1.1.0&REQUEST=GetFeature&TYPENAME=view_pp_ogd"
    "&OUTPUTFORMAT=application/vnd.geo%2Bjson&SRSNAME=EPSG:4326"
)
OUT = pathlib.Path(__file__).resolve().parent.parent / "public" / "data" / "blue.json"


def main():
    with urllib.request.urlopen(WFS, timeout=300) as r:
        data = json.load(r)
    spots = []
    for f in data["features"]:
        p = f["properties"]
        if p.get("art") != "Blaue Zone":
            continue
        lon, lat = f["geometry"]["coordinates"][:2]
        minutes = int(p["parkdauer"]) if p.get("parkdauer") else 0
        spots.append([round(lon, 5), round(lat, 5), minutes])
    spots.sort()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"source": "Stadt Zürich OGD, Stand Ende 2021", "spots": spots}, separators=(",", ":")))
    print(f"{len(spots)} blue-zone spaces -> {OUT}")


if __name__ == "__main__":
    main()
