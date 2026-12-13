# Blue Zone ZH

Small static web app (add to iPhone home screen) that shows all blue-zone street
parking spaces in the city of Zurich and remembers where you parked.

- `public/` is the whole site, no build step. Serve it over HTTPS (needed for GPS).
- `python3 scripts/fetch-data.py` regenerates `public/data/blue.json` (lon, lat, max minutes, PLZ) from the
  Stadt Zürich open data WFS (data as of end of 2021; the city no longer updates it). The PLZ
  comes from swisstopo's official postcode polygons (no Python packages needed).
- Map: swisstopo light base map (vector tiles), MapLibre GL (vendored in `public/vendor`).
- The car position is stored in `localStorage` on the phone only.
- Bump the cache names in `public/sw.js` when changing files, or the phone keeps the old ones.
