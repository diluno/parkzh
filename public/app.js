import * as maplibregl from './vendor/maplibre-gl.mjs';

const STORE_KEY = 'bluezone.car.v1';
const CARD_KEY = 'bluezone.card.v1';   // PLZ of the resident parking card (Anwohnerparkkarte)
const BLUE = '#0057a8';
const GREEN = '#17803d';
const ZURICH = [8.5417, 47.3769];
const $ = (id) => document.getElementById(id);

// ---------- state ----------
let spots = [];            // [lon, lat, minutes, plz]
let cardPlz = Number(localStorage.getItem(CARD_KEY)) || 0;
let car = loadCar();       // {lon, lat, time, note, where}
let carMarker = null;
let lastFix = null;        // last known user position {lon, lat, acc}
let tickTimer = null;

function loadCar() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || null; } catch { return null; }
}
function saveCar() {
  if (car) localStorage.setItem(STORE_KEY, JSON.stringify(car));
  else localStorage.removeItem(STORE_KEY);
}

// ---------- map ----------
const map = new maplibregl.Map({
  container: 'map',
  style: 'https://vectortiles.geo.admin.ch/styles/ch.swisstopo.lightbasemap.vt/style.json',
  center: car ? [car.lon, car.lat] : ZURICH,
  zoom: car ? 16.5 : 13,
  minZoom: 10,
  maxZoom: 19,
  maxBounds: [[8.2, 47.2], [8.9, 47.55]],
  attributionControl: { compact: true },
  pitchWithRotate: false,
});
map.touchZoomRotate.disableRotation();
map.dragRotate.disable();

const geolocate = new maplibregl.GeolocateControl({
  positionOptions: { enableHighAccuracy: true, timeout: 15000 },
  trackUserLocation: true,
  showAccuracyCircle: true,
  fitBoundsOptions: { maxZoom: 17 },
});
map.addControl(geolocate, 'top-right');
geolocate.on('geolocate', (e) => {
  lastFix = { lon: e.coords.longitude, lat: e.coords.latitude, acc: e.coords.accuracy };
  renderCar();
});

const dataReady = fetch('data/blue.json').then((r) => r.json()).then((d) => {
  spots = d.spots;
  renderMeta();
  return d;
});

map.on('load', async () => {
  await dataReady;
  map.addSource('blue', {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: spots.map(([lon, lat, min, plz]) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: { min, plz },
      })),
    },
  });
  map.addLayer({
    id: 'blue-spots',
    type: 'circle',
    source: 'blue',
    paint: {
      'circle-color': spotColor(),
      'circle-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0.5, 15, 0.9],
      'circle-radius': ['interpolate', ['exponential', 1.6], ['zoom'], 11, 0.8, 14, 2, 16, 4, 18, 9, 19, 13],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 14, 0, 16, 1, 18, 2],
    },
  });

  map.on('click', 'blue-spots', (e) => {
    const f = e.features[0];
    const { min, plz } = f.properties;
    const label = plz === cardPlz ? 'No limit with your card'
      : !min || min === 60 ? '1 hour with disc' : `Max. ${fmtDuration(min)}`;
    new maplibregl.Popup({ closeButton: false, offset: 8 })
      .setLngLat(f.geometry.coordinates)
      .setHTML(`${label}<small>Blue zone · ${plz || '?'}</small>`)
      .addTo(map);
  });
  map.on('mouseenter', 'blue-spots', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'blue-spots', () => { map.getCanvas().style.cursor = ''; });

  if (!car) geolocate.trigger();
  renderCar();
  if (car && !car.where) lookupAddress();
});

function spotColor() {
  return cardPlz ? ['case', ['==', ['get', 'plz'], cardPlz], GREEN, BLUE] : BLUE;
}

function renderMeta() {
  const count = `${spots.length.toLocaleString('de-CH')} blue-zone spaces`;
  $('countHint').textContent = count;
  $('cardHint').innerHTML = cardPlz ? `<i class="swatch"></i>Free with card ${cardPlz}` : 'Data 2021';
  $('cardPlz').value = cardPlz || '';
}

function setCard(value) {
  const plz = /^\d{4}$/.test(value) ? Number(value) : 0;
  cardPlz = plz;
  if (plz) localStorage.setItem(CARD_KEY, String(plz)); else localStorage.removeItem(CARD_KEY);
  if (map.getLayer('blue-spots')) map.setPaintProperty('blue-spots', 'circle-color', spotColor());
  renderMeta();
  renderCar();
}

$('cardPlz').addEventListener('change', (e) => setCard(e.target.value.trim()));
$('info').addEventListener('close', () => setCard($('cardPlz').value.trim()));

// keep MapLibre's bottom controls above the sheet
const sheetObserver = new ResizeObserver(() => {
  document.documentElement.style.setProperty('--sheet-h', `${$('sheet').offsetHeight}px`);
  map.resize();
});
sheetObserver.observe($('sheet'));

// ---------- views ----------
function show(view) {
  document.body.dataset.view = view;
  $('crosshair').hidden = view !== 'pick';
}

function toast(msg, ms = 3000) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}

// ---------- parking ----------
function getPosition() {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('No location on this device'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lon: p.coords.longitude, lat: p.coords.latitude, acc: p.coords.accuracy }),
      reject,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
    );
  });
}

async function parkAt(lon, lat) {
  car = { lon, lat, time: Date.now(), note: '', where: null };
  saveCar();
  renderCar();
  map.easeTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 17) });
  lookupAddress();
}

$('parkGps').addEventListener('click', async () => {
  const btn = $('parkGps');
  btn.disabled = true;
  btn.firstElementChild.textContent = 'Locating…';
  try {
    const pos = await getPosition();
    lastFix = pos;
    await parkAt(pos.lon, pos.lat);
    if (pos.acc > 40) toast(`Accuracy about ${Math.round(pos.acc)} m – drag the marker if needed.`, 5000);
  } catch (err) {
    toast(err.code === 1
      ? 'Location access is off. Allow it in Settings, or pick the spot on the map.'
      : 'Could not get your location. Pick the spot on the map instead.', 5000);
    startPick();
  } finally {
    btn.disabled = false;
    btn.firstElementChild.textContent = 'Parked here';
  }
});

function startPick() {
  show('pick');
  if (map.getZoom() < 16) map.easeTo({ zoom: 17 });
}
$('parkPick').addEventListener('click', startPick);
$('pickCancel').addEventListener('click', () => renderCar());
$('pickSave').addEventListener('click', () => {
  const c = map.getCenter();
  parkAt(c.lng, c.lat);
});

$('carFocus').addEventListener('click', () => {
  if (car) map.flyTo({ center: [car.lon, car.lat], zoom: Math.max(map.getZoom(), 17) });
});

$('carClear').addEventListener('click', () => {
  if (!confirm('Forget this parking spot?')) return;
  car = null;
  saveCar();
  renderCar();
});

$('carNote').addEventListener('input', (e) => {
  if (!car) return;
  car.note = e.target.value;
  saveCar();
});
$('carNote').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });

$('infoBtn').addEventListener('click', () => $('info').showModal());

// ---------- render ----------
function renderCar() {
  clearInterval(tickTimer);
  if (!car) {
    carMarker?.remove();
    carMarker = null;
    show('empty');
    return;
  }
  show('car');

  if (!carMarker) {
    const el = document.createElement('div');
    el.className = 'car-marker';
    el.innerHTML = '<div class="plate"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 10.5 7.2 6.4A2 2 0 0 1 9.1 5h5.8a2 2 0 0 1 1.9 1.4l1.7 4.1A2 2 0 0 1 20 12.4V17a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H7v1a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-4.6a2 2 0 0 1 1.5-1.9ZM7.6 10h8.8l-1.2-3a.8.8 0 0 0-.7-.5H9.5a.8.8 0 0 0-.7.5L7.6 10ZM7 14.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4Zm10 0a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4Z"/></svg></div><div class="stem"></div><div class="foot"></div>';
    carMarker = new maplibregl.Marker({ element: el, draggable: true, anchor: 'bottom', offset: [0, 4] })
      .setLngLat([car.lon, car.lat])
      .addTo(map);
    carMarker.on('dragend', () => {
      const p = carMarker.getLngLat();
      car.lon = p.lng;
      car.lat = p.lat;
      car.where = null;
      saveCar();
      renderCar();
      lookupAddress();
    });
  } else {
    carMarker.setLngLat([car.lon, car.lat]);
  }

  $('carWhere').textContent = car.where || `${car.lat.toFixed(5)}, ${car.lon.toFixed(5)}`;
  if (document.activeElement !== $('carNote')) $('carNote').value = car.note || '';
  $('carNav').href = `https://maps.apple.com/?daddr=${car.lat},${car.lon}&dirflg=w`;

  const tick = () => {
    const parts = [`Parked ${fmtClock(new Date(car.time))}`];
    if (lastFix) parts.push(`${fmtDistance(distance(lastFix, car))} away`);
    $('carSince').textContent = parts.join(' · ');
    renderDisc();
  };
  tick();
  tickTimer = setInterval(tick, 30000);
}

// Status block: parking disc (blue zone, SSV Art. 48: Mon–Sat 08:00–19:00) or plain elapsed time.
function renderDisc() {
  const near = nearestSpot(car);
  const inBlue = near && near.dist <= 30;
  const card = $('discCard');
  card.classList.toggle('off', !inBlue);
  card.classList.remove('resident');
  document.body.dataset.state = '';

  if (!inBlue) {
    $('discTime').textContent = '—';
    $('statusLabel').textContent = 'Parked for';
    $('statusBig').textContent = fmtElapsed(car.time);
    $('statusSub').textContent = 'Not a blue-zone space';
    return;
  }

  if (cardPlz && near.plz === cardPlz) {
    card.classList.add('resident');
    $('discTime').textContent = String(cardPlz);
    $('statusLabel').textContent = 'Parked for';
    $('statusBig').textContent = fmtElapsed(car.time);
    $('statusSub').textContent = `Resident card ${cardPlz} · no disc needed`;
    return;
  }

  const minutes = near.min >= 30 && near.min <= 240 ? near.min : 60;
  const { disc, until } = discRule(new Date(car.time), minutes);
  const left = (until - Date.now()) / 60000;
  $('discTime').textContent = fmtClock(disc);
  $('statusLabel').textContent = `Move by${fmtDay(until) ? ' · ' + fmtDay(until).trim() : ''}`;
  $('statusBig').textContent = fmtClock(until);
  if (left < 0) {
    document.body.dataset.state = 'over';
    $('statusSub').textContent = `Expired ${fmtElapsed(until.getTime())} ago`;
  } else {
    if (left < 15) document.body.dataset.state = 'warn';
    $('statusSub').textContent = left < 180 ? `${fmtElapsed(Date.now() - left * 60000)} left` : `Set disc to ${fmtClock(disc)}`;
  }
}

function fmtElapsed(t) {
  const min = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h ${String(min % 60).padStart(2, '0')}`;
  return `${Math.floor(h / 24)} days`;
}

function isRestrictedDay(d) { return d.getDay() !== 0; } // Mon–Sat (holidays ignored)

function nextRestrictedMorning(from) {
  const d = new Date(from);
  d.setHours(8, 0, 0, 0);
  if (d <= from) d.setDate(d.getDate() + 1);
  while (!isRestrictedDay(d)) d.setDate(d.getDate() + 1);
  return d;
}

function discRule(arrival, minutes) {
  const h = arrival.getHours() + arrival.getMinutes() / 60;
  const restrictedNow = isRestrictedDay(arrival) && h >= 8 && h < 19;
  if (!restrictedNow) {
    const disc = nextRestrictedMorning(arrival);
    return { disc, until: new Date(disc.getTime() + minutes * 60000) };
  }
  let disc;
  if (h >= 11.5 && h < 13.5) {
    disc = new Date(arrival);
    disc.setHours(13, 30, 0, 0);
  } else {
    disc = new Date(arrival);
    disc.setSeconds(0, 0);
    const m = disc.getMinutes();
    disc.setMinutes(m < 30 ? 30 : 60);
  }
  let until = new Date(disc.getTime() + minutes * 60000);
  const endOfDay = new Date(arrival);
  endOfDay.setHours(19, 0, 0, 0);
  if (until > endOfDay) {
    // limit runs past 19:00, so the car may stay until 09:00 on the next restricted day
    const morning = nextRestrictedMorning(endOfDay);
    until = new Date(morning.getTime() + minutes * 60000);
  }
  return { disc, until };
}

function nearestSpot(p) {
  let best = null;
  const cosLat = Math.cos(p.lat * Math.PI / 180);
  for (const [lon, lat, min, plz] of spots) {
    const dx = (lon - p.lon) * cosLat;
    const dy = lat - p.lat;
    if (Math.abs(dy) > 0.001 || Math.abs(dx) > 0.001) continue;
    const d2 = dx * dx + dy * dy;
    if (!best || d2 < best.d2) best = { d2, min, plz };
  }
  return best && { dist: Math.sqrt(best.d2) * 111320, min: best.min, plz: best.plz };
}

async function lookupAddress() {
  if (!car) return;
  const { lon, lat } = car;
  const d = 0.002;
  const url = 'https://api3.geo.admin.ch/rest/services/api/MapServer/identify'
    + `?geometryType=esriGeometryPoint&geometry=${lon},${lat}&sr=4326`
    + `&imageDisplay=500,500,96&mapExtent=${lon - d},${lat - d},${lon + d},${lat + d}`
    + '&tolerance=60&layers=all:ch.bfs.gebaeude_wohnungs_register&returnGeometry=true&geometryFormat=geojson&limit=20';
  try {
    const res = await fetch(url);
    const json = await res.json();
    let best = null;
    for (const r of json.results || []) {
      const a = r.properties || r.attributes || {};
      const c = r.geometry?.coordinates;
      if (!a.strname_deinr) continue;
      const dist = Array.isArray(c) ? distance({ lon: c[0], lat: c[1] }, car) : 9999;
      if (!best || dist < best.dist) best = { dist, name: a.strname_deinr };
    }
    if (best && car && car.lon === lon && car.lat === lat) {
      car.where = best.dist < 60 ? best.name : `Near ${best.name}`;
      saveCar();
      $('carWhere').textContent = car.where;
    }
  } catch { /* offline: keep coordinates */ }
}

// ---------- helpers ----------
function distance(a, b) {
  const R = 6371000;
  const toRad = (x) => x * Math.PI / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
function fmtDistance(m) { return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`; }
function fmtClock(d) { return d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }); }
function fmtDay(d) {
  const today = new Date();
  const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1);
  if (d.toDateString() === today.toDateString()) return '';
  if (d.toDateString() === tomorrow.toDateString()) return 'tomorrow ';
  return d.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ';
}
function fmtDuration(min) {
  if (min < 60) return `${min} min`;
  if (min % 1440 === 0) return `${min / 1440} day${min > 1440 ? 's' : ''}`;
  return `${+(min / 60).toFixed(1)} h`;
}
// refresh the times when the app comes back to the foreground
document.addEventListener('visibilitychange', () => { if (!document.hidden) renderCar(); });

// ---------- offline ----------
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js');
}
