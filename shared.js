'use strict';
// Time and sun helpers used by both the main window and the desktop clocks.

// ─── Time ─────────────────────────────────────────────────────────────────────
const LOCAL_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const _formatters = new Map();

function _parts(tz, date) {
  if (!_formatters.has(tz)) {
    _formatters.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    }));
  }
  const out = {};
  for (const p of _formatters.get(tz).formatToParts(date)) out[p.type] = Number(p.value);
  return out;
}

// The zone's wall-clock time expressed as if it were UTC, for easy arithmetic
function _wallMs(tz, date) {
  const p = _parts(tz, date);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

// Preferences may be unavailable (e.g. blocked storage), so never let them throw
const prefs = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* not saved */ }
  },
};

const pad2 = n => String(n).padStart(2, '0');

function clockParts(tz, date, use12h) {
  const { hour, minute, second } = _parts(tz, date);
  return {
    hm: `${use12h ? hour % 12 || 12 : pad2(hour)}:${pad2(minute)}`,
    s: pad2(second),
    ampm: use12h ? (hour < 12 ? 'AM' : 'PM') : '',
    minutes: hour * 60 + minute,
  };
}

// Difference from local time, e.g. "Same time", "+9 hr", "-3 hr 30 min"
function offsetLabel(tz, date) {
  const mins = Math.round((_wallMs(tz, date) - _wallMs(LOCAL_TZ, date)) / 60000);
  if (mins === 0) return 'Same time';
  const h = Math.floor(Math.abs(mins) / 60), m = Math.abs(mins) % 60;
  return (mins > 0 ? '+' : '-') + [h && `${h} hr`, m && `${m} min`].filter(Boolean).join(' ');
}

function dayLabel(tz, date) {
  const day = ms => Math.floor(ms / 86400000);
  const diff = day(_wallMs(tz, date)) - day(_wallMs(LOCAL_TZ, date));
  return diff === 0 ? 'Today' : diff > 0 ? 'Tomorrow' : 'Yesterday';
}

function longDate(tz, date) {
  return date.toLocaleDateString('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' });
}

// Runs fn now and then just after every whole second. Re-aligns each time, so
// all windows stay in step and never drift.
function everySecond(fn) {
  (function run() {
    const now = new Date();
    fn(now);
    setTimeout(run, 1000 - (Date.now() % 1000) + 2);
  })();
}

// ─── Sun position (from joergdietrich/Leaflet.Terminator) ─────────────────────
const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

function sunPosition(date) {
  const n   = date / 86400000 + 2440587.5 - 2451545.0;      // days since J2000
  const gst = (18.697374558 + 24.06570982441908 * n) % 24;  // sidereal time, hours
  const L   = (280.460 + 0.9856474 * n) % 360;
  const g   = (357.528 + 0.9856003 * n) % 360;
  const lambda = L + 1.915 * Math.sin(g * D2R) + 0.02 * Math.sin(2 * g * D2R);
  const obliq  = 23.43929111 - (n / 36525) * (46.836769 / 3600);
  const alpha  = Math.atan2(Math.cos(obliq * D2R) * Math.sin(lambda * D2R), Math.cos(lambda * D2R)) * R2D;
  const delta  = Math.asin(Math.sin(obliq * D2R) * Math.sin(lambda * D2R)) * R2D;
  return { alpha, delta, gst };
}

const hourAngle = (lng, sun) => sun.gst * 15 + lng - sun.alpha;

function isDaytime(city, sun) {
  const lat = city.lat * D2R, dec = sun.delta * D2R;
  return Math.sin(lat) * Math.sin(dec) +
         Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle(city.lng, sun) * D2R) > 0;
}

// Sunrise and sunset as minutes of the city's local day
function daylight(city, sun, minutesNow) {
  const cosH = -Math.tan(city.lat * D2R) * Math.tan(sun.delta * D2R);
  const half = Math.acos(Math.max(-1, Math.min(1, cosH))) * R2D * 4; // 4 min per degree
  let ha = hourAngle(city.lng, sun) % 360;
  if (ha > 180) ha -= 360;
  if (ha < -180) ha += 360;
  const noon = (((minutesNow - ha * 4) % 1440) + 1440) % 1440;
  return { rise: Math.max(0, noon - half), set: Math.min(1440, noon + half) };
}

const SUN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-label="Day"><circle cx="12" cy="12" r="4"/><path d="M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1.1 1.1M17.3 17.3l1.1 1.1M5.6 18.4l1.1-1.1M17.3 6.7l1.1-1.1"/></svg>';
const MOON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-label="Night"><path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.2 8.2 0 1 0 10.2 10.2Z"/></svg>';
