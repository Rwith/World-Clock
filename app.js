'use strict';

const $ = id => document.getElementById(id);
const DEFAULT_CITIES = ['New York', 'London', 'Tokyo', 'Sydney'];

let use12h = prefs.get('use12h', false);
let pinned = prefs.get('cities', DEFAULT_CITIES).filter(n => CITIES.some(c => c.name === n));
let sun = sunPosition(new Date());
const cityByName = name => CITIES.find(c => c.name === name);
const cards = new Map();   // city name → card elements
const markers = new Map(); // city name → Leaflet marker

const timeText = (tz, date) => {
  const p = clockParts(tz, date, use12h);
  return p.ampm ? `${p.hm} ${p.ampm}` : p.hm;
};

// Only touch the DOM when a value changes
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };

// ─── Map ──────────────────────────────────────────────────────────────────────
let map, nightLayer;

// The night side of the Earth, as a polygon closed over the unlit pole
function nightPolygon() {
  const pole = sun.delta < 0 ? 90 : -90;
  const ring = [[pole, -360]];
  for (let lng = -360; lng <= 360; lng++) {
    const lat = Math.atan(-Math.cos(hourAngle(lng, sun) * D2R) / Math.tan(sun.delta * D2R)) * R2D;
    ring.push([lat, lng]);
  }
  ring.push([pole, 360]);
  return ring;
}

function initMap() {
  map = L.map('map', {
    crs: L.CRS.EPSG4326,
    zoomSnap: 0,
    zoomDelta: 0.75,
    zoomControl: false,
    attributionControl: false,
    maxBounds: [[-90, -180], [90, 180]],
    maxBoundsViscosity: 1,
  });
  L.control.zoom({ position: 'topright' }).addTo(map);

  // Keep the whole world exactly as wide as the window
  const worldZoom = () => Math.log2($('map').clientWidth / 512);
  map.setView([11, 0], worldZoom());
  map.setMinZoom(worldZoom()).setMaxZoom(worldZoom() + 4);
  new ResizeObserver(() => {
    const zoomedOut = map.getZoom() <= map.getMinZoom() + 0.01;
    map.invalidateSize({ pan: false });
    map.setMinZoom(worldZoom()).setMaxZoom(worldZoom() + 4);
    if (zoomedOut) map.setView([11, 0], worldZoom(), { animate: false });
  }).observe($('map'));

  L.geoJSON(window.LAND, {
    interactive: false,
    style: { stroke: false, fillColor: '#465166', fillOpacity: 1 },
  }).addTo(map);

  // Own pane so CSS can blur the shadow's edge into a soft twilight
  map.createPane('night').style.zIndex = 450;
  nightLayer = L.polygon(nightPolygon(), {
    pane: 'night',
    renderer: L.svg({ pane: 'night', padding: 0.3 }),
    stroke: false, fillColor: '#04060a', fillOpacity: 0.52, interactive: false,
  }).addTo(map);

  for (const city of CITIES) {
    const marker = L.marker([city.lat, city.lng], {
      icon: L.divIcon({ className: 'pin', html: '<i></i><span></span>', iconSize: [20, 20] }),
      title: city.name,
      alt: city.name,
    }).addTo(map);
    marker.on('click', () => {
      if (!pinned.includes(city.name)) addCity(city.name);
      highlightCard(city.name);
    });
    marker.getElement().classList.toggle('flip', city.lng > 120);
    marker.getElement().querySelector('span').textContent = city.name;
    markers.set(city.name, marker);
  }
}

function updateSun(date) {
  sun = sunPosition(date);
  nightLayer.setLatLngs(nightPolygon());
  for (const city of CITIES) {
    const el = markers.get(city.name).getElement();
    el.classList.toggle('day', isDaytime(city, sun));
    el.classList.toggle('pinned', pinned.includes(city.name));
  }
}

// ─── City cards ───────────────────────────────────────────────────────────────
function createCard(city) {
  const el = document.createElement('article');
  el.className = 'card';
  el.innerHTML = `
    <header>
      <span class="sky"></span><h2></h2>
      <button class="icon-btn pop" title="Open on desktop"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-8 8M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg></button>
      <button class="icon-btn remove" title="Remove"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
    </header>
    <p class="time"><b></b><small></small></p>
    <p class="meta"><span class="day"></span><span class="offset"></span></p>
    <div class="track"><div class="light"></div><div class="now"></div></div>`;
  const q = s => el.querySelector(s);
  q('h2').textContent = city.name;
  q('.pop').setAttribute('aria-label', `Open ${city.name} on desktop`);
  q('.remove').setAttribute('aria-label', `Remove ${city.name}`);
  q('.remove').addEventListener('click', () => removeCity(city.name));
  q('.pop').addEventListener('click', () => {
    const r = el.getBoundingClientRect();
    openClock(city, r.left + r.width / 2, r.top - 60);
  });
  el.addEventListener('pointerdown', e => {
    if (e.button === 0 && !e.target.closest('button')) startDrag(e, city, el);
  });
  $('cards').append(el);
  cards.set(city.name, {
    el, city, sky: q('.sky'), hm: q('.time b'), sec: q('.time small'),
    day: q('.day'), offset: q('.offset'), light: q('.light'), now: q('.now'),
  });
}

function updateCard(card, date) {
  const { city } = card;
  const p = clockParts(city.tz, date, use12h);
  setText(card.hm, p.hm);
  setText(card.sec, p.ampm ? `${p.s} ${p.ampm}` : p.s);
  setText(card.day, dayLabel(city.tz, date));
  setText(card.offset, offsetLabel(city.tz, date));

  const isDay = isDaytime(city, sun);
  if (card.isDay !== isDay) {
    card.isDay = isDay;
    card.el.classList.toggle('is-day', isDay);
    card.sky.innerHTML = isDay ? SUN_ICON : MOON_ICON;
  }
  if (card.minutes !== p.minutes) {
    card.minutes = p.minutes;
    const { rise, set } = daylight(city, sun, p.minutes);
    card.light.style.left  = `${rise / 14.4}%`;
    card.light.style.width = `${(set - rise) / 14.4}%`;
    card.now.style.left    = `${p.minutes / 14.4}%`;
  }
}

function saveCities() {
  prefs.set('cities', pinned);
  $('empty').hidden = pinned.length > 0;
  refresh(new Date());
}

function addCity(name) {
  if (!pinned.includes(name)) {
    pinned.push(name);
    createCard(cityByName(name));
    saveCities();
  }
  highlightCard(name);
}

function removeCity(name) {
  pinned = pinned.filter(n => n !== name);
  cards.get(name).el.remove();
  cards.delete(name);
  saveCities();
}

function highlightCard(name) {
  const { el } = cards.get(name);
  el.scrollIntoView({ block: 'nearest' });
  el.classList.remove('flash');
  void el.offsetWidth; // restart the animation
  el.classList.add('flash');
}

// ─── Add-city search ──────────────────────────────────────────────────────────
function initSearch() {
  const input = $('search'), list = $('results');
  let active = 0;

  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  const options = () => [...list.querySelectorAll('[role=option]')];
  const mark = i => {
    const all = options();
    if (!all.length) return input.removeAttribute('aria-activedescendant');
    active = (i + all.length) % all.length;
    all.forEach((o, n) => o.setAttribute('aria-selected', n === active));
    all[active].scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', all[active].id);
  };
  const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function render() {
    const query = plain(input.value.trim());
    const found = CITIES
      .filter(c => !pinned.includes(c.name) && plain(c.name).includes(query))
      .sort((a, b) => a.name.localeCompare(b.name));
    list.replaceChildren(...found.map((c, i) => {
      const li = document.createElement('li');
      li.id = `opt-${i}`;
      li.setAttribute('role', 'option');
      const time = document.createElement('span');
      time.textContent = timeText(c.tz, new Date());
      li.append(c.name, time);
      li.addEventListener('pointerdown', e => { e.preventDefault(); choose(c.name); });
      return li;
    }));
    if (!found.length) {
      const li = document.createElement('li');
      li.className = 'none';
      li.textContent = 'No matching cities';
      list.append(li);
    }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    mark(0);
  }

  function choose(name) {
    addCity(name);
    input.value = '';
    close();
    input.blur();
  }

  input.addEventListener('focus', render);
  input.addEventListener('input', render);
  input.addEventListener('blur', close);
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); mark(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); mark(active - 1); }
    else if (e.key === 'Enter') { options()[active]?.dispatchEvent(new PointerEvent('pointerdown', { cancelable: true })); }
    else if (e.key === 'Escape') { input.blur(); }
  });
}

// ─── Drag a card out to make a desktop clock ──────────────────────────────────
function startDrag(e, city, cardEl) {
  e.preventDefault();
  const startX = e.clientX, startY = e.clientY;
  let ghost = null;

  const move = ev => {
    if (!ghost) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
      ghost = document.createElement('div');
      ghost.className = 'ghost';
      const name = document.createElement('span'), time = document.createElement('b');
      name.textContent = city.name;
      time.textContent = timeText(city.tz, new Date());
      ghost.append(name, time);
      document.body.append(ghost);
      cardEl.classList.add('dragging');
    }
    ghost.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px) translate(-50%, -50%)`;
  };
  const end = ev => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    cardEl.classList.remove('dragging');
    if (!ghost) return;
    ghost.remove();
    if (ev.type === 'pointerup') openClock(city, ev.clientX, ev.clientY, ev);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

// Opens a clock centred on a point: a real desktop window in the app, or a
// floating tile inside the page when running in a plain browser.
const CLOCK_SIZE = 180;
function openClock(city, x, y, ev) {
  const half = CLOCK_SIZE / 2;
  if (window.electronAPI) {
    const sx = ev ? ev.screenX : window.screenX + x;
    const sy = ev ? ev.screenY : window.screenY + y;
    window.electronAPI.spawnClock(city.name, sx - half, sy - half);
    return;
  }
  const frame = document.createElement('iframe');
  frame.className = 'floating';
  frame.title = `${city.name} clock`;
  frame.src = `clock.html?name=${encodeURIComponent(city.name)}`;
  frame.style.left = `${Math.max(0, Math.min(innerWidth - CLOCK_SIZE, x - half))}px`;
  frame.style.top  = `${Math.max(0, Math.min(innerHeight - CLOCK_SIZE, y - half))}px`;
  document.body.append(frame);
}
window.addEventListener('message', e => {
  if (e.data !== 'close-clock') return;
  document.querySelectorAll('iframe.floating').forEach(f => {
    if (f.contentWindow === e.source) f.remove();
  });
});

// ─── Refresh ──────────────────────────────────────────────────────────────────
function refresh(date) {
  const p = clockParts(LOCAL_TZ, date, use12h);
  setText($('local-hm'), p.hm);
  setText($('local-s'), p.ampm ? `${p.s} ${p.ampm}` : p.s);
  setText($('local-date'), longDate(LOCAL_TZ, date));
  updateSun(date);
  cards.forEach(card => updateCard(card, date));
}

function initFormatToggle() {
  const btn = $('format');
  const label = () => { btn.textContent = use12h ? '12-hour' : '24-hour'; };
  btn.addEventListener('click', () => {
    use12h = !use12h;
    prefs.set('use12h', use12h);
    label();
    refresh(new Date());
  });
  label();
}

document.body.classList.toggle('win-overlay', window.electronAPI?.platform === 'win32');
document.body.classList.toggle('mac-overlay', window.electronAPI?.platform === 'darwin');
$('local-zone').textContent = LOCAL_TZ.split('/').pop().replace(/_/g, ' ');
initMap();
pinned.forEach(name => createCard(cityByName(name)));
$('empty').hidden = pinned.length > 0;
initSearch();
initFormatToggle();
everySecond(refresh);
