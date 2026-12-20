// Échelle graphique de la vue 3D : longueur « ronde » dont la largeur à l'écran suit le zoom (à la cible ; la perspective la fait varier ailleurs).
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { FT, prefs } from './units.js';

// Plus grande longueur 1-2-5 × 10^n (m) qui tient dans maxPx pixels, à pxPerM pixels par mètre
export function niceScale(pxPerM, maxPx = 140) {
  const maxM = maxPx / pxPerM, p = 10 ** Math.floor(Math.log10(maxM)), f = maxM / p;
  const m = (f >= 5 ? 5 : f >= 2 ? 2 : 1) * p;
  return { meters: m, px: m * pxPerM };
}
export const fmtScale = (m) => (m >= 1000 ? `${m / 1000} km` : m >= 1 ? `${m} m` : `${Math.round(m * 100)} cm`);

// Barre d'échelle dans l'unité choisie : { px, label }
export function scaleFor(pxPerM, unit = 'm', maxPx = 140) {
  if (unit === 'ft') {
    const { meters: ft, px } = niceScale(pxPerM / FT, maxPx); // ici « meters » est en pieds
    return { px, label: ft >= 5280 ? `${+(ft / 5280).toFixed(2)} mi` : `${ft} ft` };
  }
  const { meters, px } = niceScale(pxPerM, maxPx);
  return { px, label: fmtScale(meters) };
}

let raf = 0;
function update() {
  raf = 0;
  const el = $('scalebar'), vs = state.deck?.viewManager?.getViewState?.();
  el.hidden = !vs || $('viewer').hidden;
  if (el.hidden) return;
  const { px, label } = scaleFor(2 ** vs.zoom, prefs.length); // OrbitView : 2^zoom pixels par mètre à la cible
  $('scalebar-bar').style.width = px.toFixed(1) + 'px';
  $('scalebar-label').textContent = label;
}

export function initScaleBar() {
  hooks.viewListeners.push(() => { if (!raf) raf = requestAnimationFrame(update); });
  addEventListener('resize', update);
}
export const refreshScaleBar = () => { if (!raf) raf = requestAnimationFrame(update); };
