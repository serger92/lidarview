// Terrain : courbes de niveau (marching squares sur la grille du sol) et bouton « Terrain nu ».
import { LineLayer, TextLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';

// Segments des courbes de niveau tous les `interval` m (altitude absolue = relative + oz).
// La grille est sous-échantillonnée (moyenne par blocs) pour rester sous `maxCells` cellules.
export function contourSegments(g, interval, oz, maxCells = 160000) {
  const f = Math.max(1, Math.ceil(g.W / Math.sqrt(maxCells))), w = Math.floor(g.W / f);
  const v = new Float32Array(w * w), cs = g.cell * f;
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
    let s = 0, c = 0;
    for (let dj = 0; dj < f; dj++) for (let di = 0; di < f; di++) { const t = g.z[(j * f + dj) * g.W + i * f + di]; if (!Number.isNaN(t)) { s += t; c++; } }
    v[j * w + i] = c ? s / c : NaN;
  }
  const px = (i) => (i * f + (f - 1) / 2 - g.N + 0.5) * g.cell; // centre du nœud i en coordonnées relatives
  const src = [], dst = [], lev = [];
  const EDGES = [[], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [[0, 1], [2, 3]], [[0, 2]], [[2, 3]], [[2, 3]], [[0, 2]], [[3, 0], [1, 2]], [[1, 2]], [[1, 3]], [[0, 1]], [[3, 0]], []];
  for (let j = 0; j < w - 1; j++) for (let i = 0; i < w - 1; i++) {
    const a = v[j * w + i], b = v[j * w + i + 1], c = v[(j + 1) * w + i + 1], d = v[(j + 1) * w + i];
    if (Number.isNaN(a + b + c + d)) continue;
    const lo = Math.min(a, b, c, d) + oz, hi = Math.max(a, b, c, d) + oz;
    for (let L = Math.ceil(lo / interval) * interval; L <= hi; L += interval) {
      const l = L - oz;
      const code = (a >= l ? 1 : 0) | (b >= l ? 2 : 0) | (c >= l ? 4 : 0) | (d >= l ? 8 : 0);
      for (const [e1, e2] of EDGES[code]) {
        const pt = (e) => { // point d'intersection sur l'arête e (0 bas, 1 droite, 2 haut, 3 gauche)
          const x0 = px(i), x1 = px(i + 1), y0 = px(j), y1 = px(j + 1);
          if (e === 0) return [x0 + ((l - a) / (b - a)) * cs, y0];
          if (e === 1) return [x1, y0 + ((l - b) / (c - b)) * cs];
          if (e === 2) return [x0 + ((l - d) / (c - d)) * cs, y1];
          return [x0, y0 + ((l - a) / (d - a)) * cs];
        };
        src.push(pt(e1)); dst.push(pt(e2)); lev.push(L);
        if (lev.length > 600000) return { src, dst, lev };
      }
    }
  }
  return { src, dst, lev };
}

let cache = null; // { ground, interval, data }
function contours() {
  const g = state.ground;
  if (!g) return null;
  const interval = +$('contour-step').value;
  if (cache?.ground === g && cache.interval === interval) return cache.data;
  const oz = state.store.origin[2], seg = contourSegments(g, interval, oz), n = seg.lev.length;
  const a = new Float32Array(n * 3), b = new Float32Array(n * 3), col = new Uint8Array(n * 4), idx = [];
  for (let i = 0; i < n; i++) {
    const z = seg.lev[i] - oz + 0.4, major = seg.lev[i] % (interval * 5) === 0;
    a.set([seg.src[i][0], seg.src[i][1], z], 3 * i); b.set([seg.dst[i][0], seg.dst[i][1], z], 3 * i);
    col.set(major ? [255, 235, 120, 255] : [255, 255, 255, 190], 4 * i);
    if (major && idx.length < 70 && i % 220 === 0) idx.push({ p: [seg.src[i][0], seg.src[i][1], z], text: `${seg.lev[i]} m` });
  }
  const data = { n, a, b, col, labels: idx };
  cache = { ground: g, interval, data };
  return data;
}

function layers(k) {
  if (!$('contours-on').checked) return [];
  const c = contours();
  if (!c || !c.n) return [];
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
  return [
    new LineLayer({
      id: 'contours', data: { length: c.n, attributes: { getSourcePosition: { value: c.a, size: 3 }, getTargetPosition: { value: c.b, size: 3 }, getColor: { value: c.col, size: 4, normalized: true } } },
      getWidth: 1.4, widthUnits: 'pixels', modelMatrix: m,
    }),
    new TextLayer({
      id: 'contour-labels', data: c.labels, getPosition: (d) => d.p, getText: (d) => d.text, getSize: 11, sizeUnits: 'pixels', getColor: [255, 240, 190],
      background: true, getBackgroundColor: [20, 22, 28, 190], backgroundPadding: [4, 2], fontFamily: 'system-ui, sans-serif', modelMatrix: m,
    }),
  ];
}

// « Terrain nu » : seules les classes sol et eau restent affichées
export function bareTerrain() {
  const s = state.store;
  if (!s) return;
  const present = new Set(s.cls);
  state.hidden.clear();
  for (const c of present) if (c !== 2 && c !== 9) state.hidden.add(c);
  hooks.classesChanged();
  hooks.render();
}

export function initTerrain() {
  hooks.layerProviders.push(layers);
  $('contours-on').onchange = () => hooks.refresh();
  $('contour-step').onchange = () => hooks.refresh();
}
