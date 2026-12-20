// Coupe (tranche) : paramètres, masque de points visibles, réglages.
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { adv, keepReturn } from './adv.js';
import { isoCache } from './outliers.js';

// Normale de la tranche n = (sin a, cos a) ; à a = 0 la tranche est y ∈ [d - e/2, d + e/2].
export function cutParams() {
  const a = +$('cut-angle').value;
  const r = (a * Math.PI) / 180;
  return { on: $('cut-on').checked, nx: Math.sin(r), ny: Math.cos(r), d: +$('cut-offset').value, t: +$('cut-thick').value, a };
}

// Fenêtre d'altitude (m, IGN69) → bornes relatives à l'origine ; inactive tant qu'elle couvre toute la plage
export function altWindow(lo, hi, min, max, oz) {
  return { on: lo > min || hi < max, lo: lo - oz, hi: hi - oz };
}
export function altParams() {
  const s = state.store;
  if (!s) return { on: false };
  return altWindow(+$('alt-min').value, +$('alt-max').value, +$('alt-min').min, +$('alt-max').max, s.origin[2]);
}

// 1 = point affiché (classe non masquée, dans la fenêtre d'altitude et dans la tranche si elle est active)
// Part de la végétation (classes 3 à 5) conservée : un tirage fixe par point évite le scintillement quand on change le curseur
export const vegKeep = () => +($('veg-keep')?.value ?? 1);
const keepVeg = (i, keep) => ((Math.imul(i, 2654435761) >>> 0) / 4294967296) < keep;

export function visibleMask(s, from = 0) {
  const vk = vegKeep(), iLo = adv.intOn ? (adv.intLo / 100) * (s.maxInten || 1) : -1, iHi = adv.intOn ? (adv.intHi / 100) * (s.maxInten || 1) : Infinity;
  const rm = adv.retMode, am = adv.angMax, hasRet = !!s.ret, hasAng = !!s.ang;
  const { on, nx, ny, d, t } = cutParams();
  const alt = altParams(), L = state.lasso && state.lasso.mode !== 'pending' ? state.lasso : null;
  const outOn = adv.outliers && s.zLo !== undefined;
  const isoC = adv.isoNoise && isoCache().session === state.session ? isoCache() : null, iso = isoC?.iso, isoN = isoC?.n || 0;
  const mask = new Uint8Array(s.n);
  for (let i = from; i < s.n; i++) {
    if (state.hidden.has(s.cls[i])) continue;
    if (iso && i < isoN && iso[i]) continue; // point isolé en l'air
    if (outOn && (s.pos[3 * i + 2] < s.zLo || s.pos[3 * i + 2] > s.zHi)) continue; // point aberrant
    if (L && L.inside(s.pos[3 * i], s.pos[3 * i + 1], s.pos[3 * i + 2]) !== (L.mode === 'isolate')) continue; // lasso : masquer = retirer l'intérieur, isoler = ne garder que lui
    if (adv.intOn && (s.inten[i] < iLo || s.inten[i] > iHi)) continue; // intensité hors de la plage choisie
    if (hasRet && rm !== 'all' && !keepReturn(s.ret[i], rm)) continue;
    if (hasAng && am < 90 && Math.abs(s.ang[i]) > am) continue; // angle de balayage trop oblique
    if (vk < 1 && s.cls[i] >= 3 && s.cls[i] <= 5 && !keepVeg(i, vk)) continue;
    if (alt.on && (s.pos[3 * i + 2] < alt.lo || s.pos[3 * i + 2] > alt.hi)) continue;
    if (on && Math.abs(s.pos[3 * i] * nx + s.pos[3 * i + 1] * ny - d) > t / 2) continue;
    mask[i] = 1;
  }
  return mask;
}

export function updateCutRange() {
  const r = state.store.radius;
  $('cut-offset').min = -Math.ceil(r * 1.42);
  $('cut-offset').max = Math.ceil(r * 1.42);
}

// Plage du filtre d'altitude d'après l'emprise verticale du nuage ; `reset` remet la fenêtre pleine
export function updateAltRange(reset) {
  const s = state.store, oz = s.origin[2];
  const min = Math.floor(oz + s.zMin), max = Math.ceil(oz + s.zMax);
  const wasFull = reset || (+$('alt-min').value <= +$('alt-min').min && +$('alt-max').value >= +$('alt-max').max);
  for (const id of ['alt-min', 'alt-max']) { $(id).min = min; $(id).max = max; }
  if (wasFull) { $('alt-min').value = min; $('alt-max').value = max; }
  showAlt();
}
// Fixe la fenêtre d'altitude (m, IGN69) et redessine
export function setAltWindow(lo, hi) { $('alt-min').value = lo; $('alt-max').value = hi; showAlt(); hooks.render(); }
function showAlt() {
  const lo = +$('alt-min').value, hi = +$('alt-max').value;
  $('alt-label').textContent = `${lo} – ${hi} m`;
  $('alt-reset').hidden = !altParams().on;
}

// Regroupe les appels : fn n'est exécutée qu'une fois par image, quel que soit le nombre d'événements reçus entre-temps
export function perFrame(fn, raf = (f) => requestAnimationFrame(f)) {
  let pending = false;
  return () => { if (pending) return; pending = true; raf(() => { pending = false; fn(); }); };
}

export function initCut() {
  const later = perFrame(() => hooks.render()); // curseurs : un seul recalcul des points par image
  const onAlt = (changed) => () => {
    if (+$('alt-min').value > +$('alt-max').value) (changed === 'min' ? $('alt-max') : $('alt-min')).value = $(changed === 'min' ? 'alt-min' : 'alt-max').value;
    showAlt(); later();
  };
  $('alt-min').oninput = onAlt('min');
  $('alt-max').oninput = onAlt('max');
  $('alt-reset').onclick = () => { $('alt-min').value = $('alt-min').min; $('alt-max').value = $('alt-max').max; showAlt(); hooks.render(); };
  $('cut-on').onchange = () => hooks.render();
  for (const id of ['cut-angle', 'cut-offset', 'cut-thick']) {
    $(id).oninput = () => { $('cut-on').checked = true; later(); };
  }
}
export { keepVeg };
