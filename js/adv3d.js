// Options avancées de la vue 3D : branchement des commandes de la section « Options avancées 3D » sur state.adv,
// calques d'aide (grille, boîte avec cotes, axes), fond, tons, compteur d'images et capture en haute résolution.
import { LineLayer, TextLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { adv, DEFAULTS, resetLightGrid } from './adv.js';
import { applyOutliers, updateIsolated, isoCache } from './outliers.js';
import { applyViews, controllerOptions, goToView } from './render.js';
import { syncEdl, frames } from './edl.js';
import { refreshSky } from './sky.js';

const KEY = 'adv3d';
// Pas « rond » (1, 2, 5 × 10^n) donnant environ n divisions sur une étendue
export function niceStep(range, n = 8) {
  const raw = range / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}

// [id, clé de adv, type, action(s)] : actions = 'views' | 'controller' | 'layers' | 'build' | 'edl' | 'tone' | 'bg' | 'fps'
const BIND = [
  ['a3-fov', 'fov', 'n', 'views'], ['a3-lock-tilt', 'lockTilt', 'b', ''], ['a3-lock-rot', 'lockRot', 'b', ''],
  ['a3-inertia', 'inertia', 'n', 'controller'], ['a3-zoomspeed', 'zoomSpeed', 'n', 'controller'], ['a3-rotsens', 'rotSens', 'n', ''],
  ['a3-dof', 'dof', 'n', 'edl'], ['a3-dof-focus', 'dofFocus', 'n', 'edl'],
  ['a3-shape', 'shape', 's', 'layers'], ['a3-sizemode', 'sizeMode', 's', 'layers'], ['a3-sizem', 'sizeMeters', 'n', 'layers'], ['a3-edlr', 'edlRadius', 'n', 'edl'],
  ['a3-light', 'light', 'b', 'build'], ['a3-light-az', 'lightAz', 'n', 'build'], ['a3-light-el', 'lightEl', 'n', 'build'], ['a3-ambient', 'ambient', 'n', 'build'],
  ['a3-bright', 'bright', 'n', 'tone'], ['a3-contrast', 'contrast', 'n', 'tone'], ['a3-sat', 'sat', 'n', 'tone'], ['a3-gamma', 'gamma', 'n', 'tone'],
  ['a3-ramp', 'ramp', 's', 'build'], ['a3-alt-on', 'altOn', 'b', 'build'], ['a3-alt-lo', 'altLo', 'n', 'build'], ['a3-alt-hi', 'altHi', 'n', 'build'],
  ['a3-outliers', 'outliers', 'b', 'outliers'], ['a3-iso', 'isoNoise', 'b', 'iso'], ['a3-int-on', 'intOn', 'b', 'build'], ['a3-int-lo', 'intLo', 'n', 'build'], ['a3-int-hi', 'intHi', 'n', 'build'], ['a3-ret', 'retMode', 's', 'build'], ['a3-ang', 'angMax', 'n', 'build'],
  ['a3-near', 'nearCut', 'n', 'views'], ['a3-far', 'farCut', 'n', 'views'], ['a3-vegz', 'vegZ', 'n', 'build'], ['a3-bldz', 'bldZ', 'n', 'build'],
  ['a3-grid', 'grid', 'b', 'layers'], ['a3-box', 'box', 'b', 'layers'], ['a3-axes', 'axes', 'b', 'layers'],
  ['a3-bg', 'bg', 's', 'bg'], ['a3-bgcolor', 'bgColor', 's', 'bg'],
  ['a3-quality', 'quality', 'b', ''], ['a3-qfrac', 'qualityFrac', 'n', ''], ['a3-fps', 'fps', 'b', 'fps'],
];
const FMT = { 'a3-fov': (v) => `${v}°`, 'a3-inertia': (v) => `${v} ms`, 'a3-zoomspeed': (v) => `×${(v / 0.01).toFixed(1)}`, 'a3-rotsens': (v) => `×${(+v).toFixed(1)}`, 'a3-dof': (v) => (+v ? `${v} px` : 'non'), 'a3-dof-focus': (v) => `×${(+v).toFixed(1)}`,
  'a3-sizem': (v) => `${(+v).toFixed(2)} m`, 'a3-edlr': (v) => (+v).toFixed(1), 'a3-light-az': (v) => `${v}°`, 'a3-light-el': (v) => `${v}°`, 'a3-ambient': (v) => `${Math.round(v * 100)} %`,
  'a3-bright': (v) => `${Math.round(v * 100)} %`, 'a3-contrast': (v) => `${Math.round(v * 100)} %`, 'a3-sat': (v) => `${Math.round(v * 100)} %`, 'a3-gamma': (v) => (+v).toFixed(2),
  'a3-int-lo': (v) => `${v} %`, 'a3-int-hi': (v) => `${v} %`, 'a3-ang': (v) => `${v}°`, 'a3-near': (v) => (+v ? `${Math.round(v * 100)} %` : 'non'), 'a3-far': (v) => (+v ? `×${(+v).toFixed(1)}` : 'non'),
  'a3-vegz': (v) => `×${(+v).toFixed(1)}`, 'a3-bldz': (v) => `×${(+v).toFixed(1)}`, 'a3-qfrac': (v) => `${Math.round(v * 100)} %` };

let toneSvg = null, lastTone = '';
export const toneFilter = () => `brightness(${adv.bright}) contrast(${adv.contrast}) saturate(${adv.sat})${adv.gamma !== 1 ? ' url(#a3-gamma-filter)' : ''}`;
function applyTone() {
  const cv = state.deck?.canvas; if (!cv) return;
  const f = toneFilter(), plain = adv.bright === 1 && adv.contrast === 1 && adv.sat === 1 && adv.gamma === 1;
  const key = f + adv.gamma; // l'exposant du gamma n'apparaît pas dans le filtre CSS
  if (key === lastTone) return;
  lastTone = key;
  for (const c of toneSvg.querySelectorAll('feFuncR,feFuncG,feFuncB')) c.setAttribute('exponent', adv.gamma);
  cv.style.filter = plain ? '' : f;
}

// Fond de la vue : dégradé du thème, couleur unie ou transparent (damier). La brume suit la couleur de l'horizon.
function applyBg() {
  const root = document.documentElement, v = $('viewer');
  v.classList.toggle('bg-transparent', adv.bg === 'transparent');
  $('a3-bgcolor').parentElement.hidden = adv.bg !== 'solid';
  if (adv.bg === 'solid') { root.style.setProperty('--sky-top', adv.bgColor); root.style.setProperty('--sky-bottom', adv.bgColor); }
  else { root.style.removeProperty('--sky-top'); root.style.removeProperty('--sky-bottom'); refreshSky(); }
  state.deck?.redraw('bg');
}

// ---------- Aides visuelles : grille, boîte, axes ----------
const noDepth = { depthCompare: 'always', depthWriteEnabled: false };
function helpers(k) {
  const s = state.store; if (!s || !(adv.grid || adv.box || adv.axes)) return [];
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], R = s.radius, [ox, oy, oz] = s.origin, z0 = s.zMin, z1 = s.zMax, lines = [], texts = [];
  const L = (a, b, c) => lines.push({ a, b, c });
  if (adv.grid) {
    const st = niceStep(2 * R), c = [170, 190, 220, 110], x0 = Math.ceil((ox - R) / st) * st, y0 = Math.ceil((oy - R) / st) * st;
    for (let X = x0; X <= ox + R; X += st) { L([X - ox, -R, z0], [X - ox, R, z0], c); texts.push({ p: [X - ox, -R, z0], t: String(Math.round(X)) }); }
    for (let Y = y0; Y <= oy + R; Y += st) { L([-R, Y - oy, z0], [R, Y - oy, z0], c); texts.push({ p: [-R, Y - oy, z0], t: String(Math.round(Y)) }); }
  }
  if (adv.box) {
    const c = [255, 210, 80, 220], P = (x, y, z) => [x, y, z];
    for (const z of [z0, z1]) { L(P(-R, -R, z), P(R, -R, z), c); L(P(R, -R, z), P(R, R, z), c); L(P(R, R, z), P(-R, R, z), c); L(P(-R, R, z), P(-R, -R, z), c); }
    for (const [x, y] of [[-R, -R], [R, -R], [R, R], [-R, R]]) L(P(x, y, z0), P(x, y, z1), c);
    texts.push({ p: [0, -R, z1], t: `${Math.round(2 * R)} m` }, { p: [R, 0, z1], t: `${Math.round(2 * R)} m` }, { p: [-R, -R, (z0 + z1) / 2], t: `${Math.round(z1 - z0)} m ↕` });
  }
  if (adv.axes) {
    const a = R * 0.3, o = [-R, -R, z0];
    L(o, [o[0], o[1] + a, z0], [235, 80, 80, 255]); L(o, [o[0] + a, o[1], z0], [80, 200, 110, 255]); L(o, [o[0], o[1], z0 + a], [90, 150, 255, 255]);
    texts.push({ p: [o[0], o[1] + a, z0], t: 'N' }, { p: [o[0] + a, o[1], z0], t: 'E' }, { p: [o[0], o[1], z0 + a], t: `↑ ${Math.round(a)} m` });
  }
  return [
    new LineLayer({ id: 'adv-lines', data: lines, getSourcePosition: (d) => d.a, getTargetPosition: (d) => d.b, getColor: (d) => d.c, getWidth: 1.5, widthUnits: 'pixels', modelMatrix: m, parameters: noDepth }),
    new TextLayer({ id: 'adv-texts', data: texts, getPosition: (d) => d.p, getText: (d) => d.t, getSize: 12, sizeUnits: 'pixels', getColor: [255, 255, 255, 255], background: true, getBackgroundColor: [20, 24, 32, 190], backgroundPadding: [3, 1], fontFamily: 'system-ui, sans-serif', modelMatrix: m, parameters: noDepth }),
  ];
}

// ---------- Compteur d'images, mémoire ----------
let fpsTimer = 0, lastN = 0, lastT = 0;
function fpsTick() {
  const now = performance.now(), n = frames.n, s = state.shown;
  const fps = ((n - lastN) * 1000) / Math.max(1, now - lastT); lastN = n; lastT = now;
  const gpu = s ? (s.m * 16) / 1048576 : 0, heap = performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null;
  $('a3-fps-info').textContent = `${fps.toFixed(0)} images/s · ${s ? (s.m / 1e6).toFixed(2) : 0} M points · GPU ≈ ${gpu.toFixed(0)} Mo${heap != null ? ` · JS ${heap.toFixed(0)} Mo` : ''}`;
}
function setFps() {
  clearInterval(fpsTimer);
  if (adv.fps) { lastN = frames.n; lastT = performance.now(); fpsTimer = setInterval(fpsTick, 1000); fpsTick(); } else $('a3-fps-info').textContent = '';
}

// ---------- Branchement ----------
const ACT = {
  views: applyViews, controller: () => state.deck?.setProps({ controller: controllerOptions() }), layers: () => hooks.refresh(), build: () => { resetLightGrid(); hooks.render(); },
  iso: () => { if (adv.isoNoise) { updateIsolated(state.store, state.session); } outInfo(); hooks.render(); },
  outliers: () => { applyOutliers(state.store, adv.outliers); outInfo(); hooks.render(); }, edl: () => syncEdl(), tone: applyTone, bg: applyBg, fps: setFps,
};
export function outInfo() {
  const s = state.store, el = $('a3-outliers-info'), c = isoCache(), parts = [];
  if (s && s.nOut) parts.push(`${s.nOut.toLocaleString('fr-FR')} point(s) aberrant(s) détecté(s) (altitude hors de la plage plausible)`);
  if (el) el.textContent = parts.join(' · ');
  const e2 = $('a3-iso-info'); if (e2) e2.textContent = adv.isoNoise && c.session === state.session && c.iso ? `${c.count.toLocaleString('fr-FR')} point(s) isolé(s) masqué(s)` : '';
}
const read = (el, type) => (type === 'b' ? el.checked : type === 'n' ? parseFloat(el.value) : el.value);
function show(id) { const f = FMT[id], el = $(id), o = $(id + '-v'); if (o) o.textContent = f ? f(el.value) : el.value; }
function save() { try { localStorage.setItem(KEY, JSON.stringify(adv)); } catch { /* ignore */ } }

function sync() { // champs ← adv
  for (const [id, key, type] of BIND) { const el = $(id); if (type === 'b') el.checked = !!adv[key]; else el.value = adv[key]; show(id); }
  $('a3-shot-scale').value = String(adv.shotScale ?? 1); $('a3-shot-transp').checked = !!adv.shotTransp;
}

export function initAdv3d() {
  toneSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  toneSvg.setAttribute('width', 0); toneSvg.setAttribute('height', 0); toneSvg.style.position = 'absolute';
  toneSvg.innerHTML = '<filter id="a3-gamma-filter" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="gamma" exponent="1"/><feFuncG type="gamma" exponent="1"/><feFuncB type="gamma" exponent="1"/></feComponentTransfer></filter>';
  document.body.append(toneSvg);
  try { Object.assign(adv, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* ignore */ }
  adv.quality ||= false;
  sync();
  const HEAVY = new Set(['a3-light-az', 'a3-light-el', 'a3-ambient', 'a3-vegz', 'a3-bldz', 'a3-int-lo', 'a3-int-hi', 'a3-ang']); // curseurs qui reconstruisent les points : au relâchement seulement
  for (const [id, key, type, act] of BIND) {
    const el = $(id), set = () => { adv[key] = read(el, type); show(id); };
    if (HEAVY.has(id)) { el.addEventListener('input', set); el.addEventListener('change', () => { set(); save(); ACT[act](); }); continue; }
    el.addEventListener(type === 'n' && el.type === 'range' ? 'input' : 'change', () => { set(); save(); if (act) ACT[act](); });
  }
  $('a3-shot-scale').onchange = () => { adv.shotScale = +$('a3-shot-scale').value; save(); };
  $('a3-shot-transp').onchange = () => { adv.shotTransp = $('a3-shot-transp').checked; save(); };
  $('a3-v-side').onclick = () => goToView({ rotationX: 0, rotationOrbit: 90 }, 500);
  $('a3-v-iso').onclick = () => goToView({ rotationX: 35.264, rotationOrbit: 45 }, 500);
  $('a3-reset').onclick = () => { Object.assign(adv, DEFAULTS); save(); sync(); for (const a of ['views', 'controller', 'tone', 'bg', 'fps', 'edl']) ACT[a](); resetLightGrid(); hooks.render(); };
  hooks.layerProviders.push((k) => { applyTone(); outInfo(); return helpers(k); });
  const settle = hooks.onSettle;
  hooks.onSettle = (first) => { settle(first); if (adv.isoNoise && updateIsolated(state.store, state.session)) hooks.render(); };
  applyBg(); setFps();
  if (adv.fov !== 50 || adv.nearCut || adv.farCut) setTimeout(applyViews, 0);
}
