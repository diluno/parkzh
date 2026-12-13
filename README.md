# Blue Zone Zürich

**Every blue-zone parking space in the city of Zurich on one map, and a place to remember where you left your car.**

A small web app made for the iPhone home screen. It shows the 31,977 blue-zone street parking spaces from the city's open data, tells you what to set your parking disc to and when you have to move, and knows which spaces your resident parking card covers.

**→ [parkzh.vercel.app](https://parkzh.vercel.app)**

![Start screen, a car parked in the blue zone with the parking disc time, and a car parked with a resident card](docs/screens.png)

## Features

- **All blue-zone spaces** in the city as dots on a swisstopo base map. Tap one to see its time limit and postcode.
- **Save where you parked** with one tap (GPS), or place the car under a crosshair if GPS is off. Drag the marker to correct it.
- **Parking disc guide.** The app shows what to set the disc to and the time you have to move the car by. That time turns orange in the last 15 minutes and red once it has passed.
- **Resident parking card.** Enter the postcode of your *Anwohnerparkkarte* once. Spaces in that area are shown in green and need no disc.
- **Address, note and route.** The nearest street address is looked up automatically, you can add a note ("level 2", "by the bakery"), and *Route* opens Apple Maps with walking directions.
- **Works like an app.** Add it to the home screen, and it opens full screen with its own icon. It works offline once loaded.
- **Private.** Your car's position and card are stored only in your browser. There is no backend and no tracking.

## Add it to your iPhone

1. Open [parkzh.vercel.app](https://parkzh.vercel.app) in Safari.
2. Tap Share → **Add to Home Screen**.
3. Open it from the home screen and allow location access the first time you save your car.

The home-screen app has its own storage, separate from Safari. Save your car from the app, not from a Safari tab.

## Parking disc rules

The disc guide follows the Swiss rules for the blue zone (SSV Art. 48):

| You park | Set the disc to | Move by |
| --- | --- | --- |
| Mon–Sat, 08:00–19:00 | the next half hour after you arrive | one hour later |
| between 11:30 and 13:30 | 13:30 | 14:30 |
| when the limit would run past 19:00 | the next half hour after you arrive | 09:00 the next working day |
| evenings, nights and Sundays | 08:00 | 09:00 the next working day |

Public holidays are not taken into account. If the car isn't next to a blue-zone space (within 30 m), the app just shows how long you've been parked.

## Data

| What | Source | Notes |
| --- | --- | --- |
| Parking spaces | [Stadt Zürich Open Data: Öffentlich zugängliche Strassenparkplätze](https://data.stadt-zuerich.ch/dataset/geo_oeffentlich_zugaengliche_strassenparkplaetze_ogd) | **As of end of 2021.** The city no longer updates this dataset. |
| Postcodes | [swisstopo: Amtliches Ortschaftenverzeichnis](https://www.swisstopo.admin.ch/en/official-directory-of-towns-and-cities) | Each space gets the postcode of the area it lies in. |
| Base map | [swisstopo light base map](https://www.swisstopo.admin.ch/en/web-maps-base-map) (vector tiles) | © swisstopo |
| Addresses | [geo.admin.ch API](https://api3.geo.admin.ch/), federal register of buildings | Looked up live when you park. |

Construction sites and changes since 2021 are missing, so **the signs on the street always take precedence.** Resident cards are valid per postcode area, but at the edges the city's own boundaries may differ slightly from swisstopo's.

## Development

No framework, no build step, no dependencies. The whole site is the `public/` folder.

```sh
# serve it locally
python3 -m http.server 3003 --directory public
# → http://localhost:3003 (GPS needs HTTPS or localhost)

# rebuild public/data/blue.json from the city and swisstopo data
python3 scripts/fetch-data.py
```

```
public/
  index.html             markup
  style.css              all styles
  app.js                 map, car storage, disc rules, address lookup
  sw.js                  service worker (offline cache)
  data/blue.json         [lon, lat, max minutes, postcode] per space
  vendor/                MapLibre GL JS (BSD-3-Clause)
scripts/fetch-data.py    data download and postcode matching, standard library only
```

When you change files in `public/`, bump the cache name in `public/sw.js` (`bluezone-app-vN`). Otherwise installed copies keep serving the old files.

## Deployment

The repo is connected to Vercel: every push to `main` deploys [parkzh.vercel.app](https://parkzh.vercel.app). `vercel.json` serves `public/` as a static site and stops the HTML and service worker from being cached.
