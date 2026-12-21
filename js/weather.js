// Météo et neige du lieu (Open-Meteo : service public, sans clé). Seules les coordonnées arrondies et l'altitude du centre de la scène sont envoyées, et seulement au clic.
import { $ } from './util.js';
import { state } from './state.js';
import { toWgs } from './geo.js';
import { groundZ } from './ground.js';
import { getLang } from './i18n.js';
import { localeOf } from './clock.js';
import { cardinal } from './walk.js';

const API = 'https://api.open-meteo.com/v1/forecast';

export function weatherUrl(lat, lon, elevation) {
  const q = new URLSearchParams({
    latitude: lat.toFixed(2), longitude: lon.toFixed(2), elevation: String(Math.round(elevation)), timezone: 'auto', forecast_days: '3', wind_speed_unit: 'kmh',
    current: 'temperature_2m,apparent_temperature,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,snow_depth,snowfall',
    hourly: 'freezing_level_height',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,sunrise,sunset',
  });
  return `${API}?${q}`;
}

// Libellé français d'un code météo WMO (traduit ensuite par l'interface)
export function wmoText(c) {
  if (c === 0) return 'Ciel dégagé';
  if (c <= 2) return 'Peu nuageux';
  if (c === 3) return 'Couvert';
  if (c === 45 || c === 48) return 'Brouillard';
  if (c >= 51 && c <= 55) return 'Bruine';
  if (c === 56 || c === 57 || c === 66 || c === 67) return 'Pluie verglaçante';
  if (c >= 61 && c <= 65) return 'Pluie';
  if ((c >= 71 && c <= 75) || c === 77) return 'Neige';
  if (c >= 80 && c <= 82) return 'Averses';
  if (c === 85 || c === 86) return 'Averses de neige';
  if (c >= 95) return 'Orage';
  return '—';
}

// Lignes « libellé / valeur » du temps actuel et des trois prochains jours
export function describe(j, lang = 'fr') {
  const c = j.current || {}, loc = localeOf(lang), n = (v, d = 0) => (!Number.isFinite(v) ? '—' : v.toLocaleString(loc, { maximumFractionDigits: d }));
  const fl = j.hourly?.freezing_level_height, now = j.hourly?.time ? Math.max(0, j.hourly.time.indexOf(c.time?.slice(0, 13) + ':00')) : 0;
  const rows = [
    ['Temps', wmoText(c.weather_code)],
    ['Température', `${n(c.temperature_2m, 1)} °C`],
    ['Ressentie', `${n(c.apparent_temperature, 1)} °C`],
    ['Vent', c.wind_speed_10m == null ? '—' : `${n(c.wind_speed_10m)} km/h ${cardinal(c.wind_direction_10m ?? 0, lang)}`],
    ['Nuages', `${n(c.cloud_cover)} %`],
    ['Précipitations', `${n(c.precipitation, 1)} mm`],
    ['Neige au sol', c.snow_depth == null ? '—' : `${n(c.snow_depth * 100)} cm`],
    ['Isotherme 0 °C', fl && fl[now] != null ? `${n(fl[now])} m` : '—'],
  ];
  const d = j.daily, days = [];
  for (let i = 0; d && i < d.time.length; i++) {
    days.push({
      day: new Date(d.time[i] + 'T12:00').toLocaleDateString(loc, { weekday: 'short', day: 'numeric' }),
      text: wmoText(d.weather_code[i]), tmin: d.temperature_2m_min[i], tmax: d.temperature_2m_max[i], rain: d.precipitation_sum[i], snow: d.snowfall_sum[i],
      sun: `${d.sunrise[i].slice(11)} – ${d.sunset[i].slice(11)}`,
    });
  }
  return { rows, days };
}

export async function loadWeather() {
  const s = state.store;
  if (!s) return;
  const [lon, lat] = toWgs.forward([s.origin[0], s.origin[1]]);
  const z = (state.ground ? groundZ(state.ground, 0, 0) : 0) + s.origin[2];
  $('wx-go').disabled = true; $('wx-info').textContent = 'Chargement de la météo…';
  try {
    const r = await fetch(weatherUrl(lat, lon, z), { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(String(r.status));
    render(await r.json());
  } catch { $('wx-info').textContent = 'Météo non disponible'; $('wx-table').innerHTML = ''; $('wx-days').innerHTML = ''; }
  $('wx-go').disabled = false;
}

function render(j) {
  const { rows, days } = describe(j, getLang());
  const f = (v, d = 0) => (!Number.isFinite(v) ? '—' : v.toLocaleString(localeOf(getLang()), { maximumFractionDigits: d }));
  $('wx-table').innerHTML = rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
  $('wx-days').innerHTML = `<tr><th></th><th>Temps</th><th>Min / max</th><th>Pluie / neige</th></tr>` + days.map((d) => `<tr><td>${d.day}</td><td>${d.text}</td><td>${f(d.tmin)} / ${f(d.tmax)} °C</td><td>${f(d.rain, 1)} mm / ${f(d.snow, 1)} cm</td></tr>`).join('');
  $('wx-info').textContent = `${j.elevation != null ? Math.round(j.elevation) + ' m · ' : ''}Open-Meteo`;
}

export function resetWeather() { if ($('wx-table')) { $('wx-table').innerHTML = ''; $('wx-days').innerHTML = ''; $('wx-info').textContent = ''; } }
export function initWeather() { $('wx-go').onclick = loadWeather; }
