'use strict';

const $ = id => document.getElementById(id);
const city = CITIES.find(c => c.name === new URLSearchParams(location.search).get('name')) || CITIES[0];

$('name').textContent = city.name;
document.title = city.name;

everySecond(date => {
  // Read each time so the main window's 12/24-hour switch applies here too
  const p = clockParts(city.tz, date, prefs.get('use12h', false));
  $('hm').textContent = p.hm;
  $('sec').textContent = p.ampm ? `${p.s} ${p.ampm}` : p.s;
  $('meta').textContent = `${dayLabel(city.tz, date)}, ${offsetLabel(city.tz, date).toLowerCase()}`;

  const isDay = isDaytime(city, sunPosition(date));
  if ($('tile').dataset.day !== String(isDay)) {
    $('tile').dataset.day = isDay;
    $('tile').classList.toggle('is-day', isDay);
    $('sky').innerHTML = isDay ? SUN_ICON : MOON_ICON;
  }
});

$('close').addEventListener('click', () => {
  if (window.electronAPI) window.electronAPI.closeWindow();
  else parent.postMessage('close-clock', '*');
});
