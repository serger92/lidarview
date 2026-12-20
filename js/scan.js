// Balayage LiDAR : le nuage se révèle depuis le centre de la vue, comme si un scanner l'acquérait en direct.
// Les points sont filtrés par leur distance au centre (DataFilterExtension) ; un front lumineux marque la limite du balayage.
import { PathLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';

export const scan = { start: 0, on: false, r: 0, max: 1, cx: 0, cy: 0, cz: 0, dist: null, n: 0 };
const DURATION = 5200, FRONT = 0.07; // durée (ms) et largeur du front, en part du rayon maximal
let raf = 0, t0 = 0, done = false, refresh = () => {};
const ease = (t) => 1 - Math.pow(1 - t, 3);

// Distances au centre pour les points affichés (ordre du tampon de rendu)
function distances(shown, cx, cy) {
  const d = new Float32Array(shown.m); let max = 1;
  for (let q = 0; q < shown.m; q++) { const v = Math.hypot(shown.pos[3 * q] - cx, shown.pos[3 * q + 1] - cy); d[q] = v; if (v > max) max = v; }
  return { d, max };
}

export function startScan(onFrame) {
  const s = state.store, shown = state.shown, deck = state.deck;
  if (!s || !shown || !deck || scan.on) return;
  const vs = deck.viewManager.getViewState(), tg = vs.target || [0, 0, 0];
  const { d, max } = distances(shown, tg[0], tg[1]);
  Object.assign(scan, { on: true, r: 0, max, cx: tg[0], cy: tg[1], cz: s.zMin, dist: d, n: shown.m });
  t0 = performance.now(); scan.start = t0; done = false; refresh = onFrame;
  const step = (now) => {
    const t = Math.min(1, (now - t0) / DURATION);
    scan.r = ease(t) * max * (1 + FRONT * 2);
    if (t >= 1) { stopScan(); return; }
    refresh(); raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}

export function stopScan() {
  cancelAnimationFrame(raf); if (!scan.on) return;
  scan.on = false; scan.dist = null; refresh();
}
export const resetScan = () => { stopScan(); done = false; };
export const scanDone = () => done;
export const markScanDone = () => { done = true; };

// Props à fusionner dans le calque de points : actif seulement pendant le balayage et si le tampon n'a pas changé de taille
export function scanProps(m) {
  if (!scan.on || !scan.dist || scan.n !== m) return null;
  const w = scan.max * FRONT;
  return { dist: scan.dist, radius: scan.r, width: w };
}

// Anneau lumineux au sol et colonne de lumière au centre
export function scanLayers(k) {
  if (!scan.on || scan.r <= 0) return [];
  const z = (scan.cz + 0.3) * k, N = 96, ring = [];
  for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI * 2; ring.push([scan.cx + Math.cos(a) * scan.r, scan.cy + Math.sin(a) * scan.r, z]); }
  const fade = Math.max(0.15, 1 - scan.r / (scan.max * 1.14));
  const mk = (id, w, a) => new PathLayer({ id, data: [ring], getPath: (p) => p, getColor: [127, 212, 255, a * fade], getWidth: w, widthUnits: 'pixels', parameters: { depthCompare: 'always' }, pickable: false });
  return [mk('scan-glow', 9, 70), mk('scan-ring', 2.5, 255)];
}

export function initScan() {
  hooks.layerProviders.push(scanLayers);
}
