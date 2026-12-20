// Ciel selon l'heure du soleil : le dégradé (et donc la brume) suit l'élévation du soleil réglée dans « Soleil et ombres ». Couleurs pures + branchement.
import { $ } from './util.js';
import { state } from './state.js';
import { toWgs } from './geo.js';
import { sunPosition, parisToUtc } from './sun.js';

// [élévation du soleil en °, haut du ciel, horizon]
const STOPS = [
  [-18, [2, 3, 10], [10, 17, 36]],
  [-6, [13, 20, 48], [58, 47, 79]],
  [0, [44, 58, 107], [232, 137, 90]],
  [6, [79, 127, 196], [242, 201, 160]],
  [20, [75, 139, 214], [188, 216, 240]],
  [60, [47, 116, 208], [185, 211, 239]],
];
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

// Couleurs { top, bottom } (hexadécimal) du ciel pour une élévation du soleil
export function skyColors(elev) {
  const e = Math.min(STOPS[STOPS.length - 1][0], Math.max(STOPS[0][0], elev));
  let i = 1; while (i < STOPS.length - 1 && e > STOPS[i][0]) i++;
  const [e0, t0, b0] = STOPS[i - 1], [e1, t1, b1] = STOPS[i], u = (e - e0) / (e1 - e0);
  const mix = (a, b) => a.map((v, k) => v + (b[k] - v) * u);
  return { top: hex(mix(t0, t1)), bottom: hex(mix(b0, b1)) };
}

function apply() {
  const root = document.documentElement, on = $('sky-sun').checked;
  if (!on || !state.store) { root.style.removeProperty('--sky-top'); root.style.removeProperty('--sky-bottom'); }
  else {
    const [lon, lat] = toWgs.forward([state.store.origin[0], state.store.origin[1]]);
    const { elevation } = sunPosition(parisToUtc($('sun-date').value, +$('sun-hour').value), lat, lon);
    const c = skyColors(elevation);
    root.style.setProperty('--sky-top', c.top); root.style.setProperty('--sky-bottom', c.bottom);
  }
  state.deck?.redraw('sky'); // la brume prend la couleur de l'horizon
}

export function initSky() {
  $('sky-sun').onchange = apply;
  $('sun-hour').addEventListener('input', () => $('sky-sun').checked && apply());
  $('sun-date').addEventListener('change', () => $('sky-sun').checked && apply());
}
export const refreshSky = () => { if ($('sky-sun').checked) apply(); };
