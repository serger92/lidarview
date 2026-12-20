// Inventaire des arbres : détection des cimes sur le modèle de hauteur de canopée (végétation au-dessus du sol), liste triable et repères 3D.
import { ScatterplotLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { groundZ } from './ground.js';
import { fmtM } from './units.js';
import { focusView } from './render.js';

// Pure. s = nuage (pos relatives, cls, n) ; g = grille du sol. Renvoie [{ x, y, z, h, r }] : cime, hauteur au-dessus du sol, rayon de houppier.
// Une cime est le maximum local de la hauteur de végétation (grille de `cell` m) sur un voisinage de `win` m, au moins `minH` m.
// Scène très étendue (plusieurs dalles) : la cellule est doublée jusqu'à tenir dans 16 millions de cellules.
export function detectTrees(s, g, { cell = 1, minH = 3, win = 2, maxN = 30000 } = {}) {
  while ((2 * (Math.ceil(s.radius / cell) + 1)) ** 2 > 16e6) cell *= 2;
  const N = Math.ceil(s.radius / cell) + 1, W = 2 * N;
  const top = new Float32Array(W * W).fill(-1), topZ = new Float32Array(W * W);
  for (let i = 0; i < s.n; i++) {
    const c = s.cls[i]; if (c < 3 || c > 5) continue;
    const x = s.pos[3 * i], y = s.pos[3 * i + 1], cx = Math.floor(x / cell) + N, cy = Math.floor(y / cell) + N;
    if (cx < 0 || cy < 0 || cx >= W || cy >= W) continue;
    const h = s.pos[3 * i + 2] - groundZ(g, x, y), k = cy * W + cx;
    if (h > top[k]) { top[k] = h; topZ[k] = s.pos[3 * i + 2]; }
  }
  const R = Math.max(1, Math.round(win / cell)), out = [];
  for (let cy = R; cy < W - R; cy++) for (let cx = R; cx < W - R; cx++) {
    const k = cy * W + cx, h = top[k];
    if (h < minH) continue;
    let isMax = true;
    for (let dy = -R; dy <= R && isMax; dy++) for (let dx = -R; dx <= R; dx++) {
      if (!dx && !dy) continue;
      const v = top[k + dy * W + dx];
      if (v > h || (v === h && (dy < 0 || (dy === 0 && dx < 0)))) { isMax = false; break; } // à égalité, le premier de la grille l'emporte
    }
    if (!isMax) continue;
    let sum = 0; // rayon du houppier : distance moyenne, sur 8 directions, jusqu'à ce que la végétation tombe sous la moitié de la hauteur
    for (let a = 0; a < 8; a++) {
      const ux = Math.cos((a * Math.PI) / 4), uy = Math.sin((a * Math.PI) / 4); let d = 0;
      while (d < 10 / cell) { d++; const px = Math.round(cx + ux * d), py = Math.round(cy + uy * d); if (px < 0 || py < 0 || px >= W || py >= W || top[py * W + px] < h * 0.5) break; }
      sum += d;
    }
    out.push({ x: (cx - N + 0.5) * cell, y: (cy - N + 0.5) * cell, z: topZ[k], h, r: Math.max(cell, (sum / 8) * cell) });
  }
  out.sort((a, b) => b.h - a.h);
  return out.slice(0, maxN);
}

// Pure. Volume du houppier (ellipsoïde de hauteur 0,6 h) et biomasse aérienne par une loi allométrique générique (ρ = 0,6 g/cm³, D ≈ 2,5 h^0,95 cm, B = 0,0509 ρ D² H kg).
// Ordre de grandeur seulement : sans espèce ni diamètre mesuré, l'erreur d'un arbre isolé peut dépasser 50 %.
export function treeMetrics(t) {
  const crownV = (4 / 3) * Math.PI * t.r * t.r * (0.3 * t.h), D = 2.5 * t.h ** 0.95, biomass = 0.0509 * 0.6 * D * D * t.h;
  return { crownV, biomass, carbon: biomass * 0.47 };
}
export function forestTotals(list) {
  let v = 0, b = 0, c = 0; for (const t of list) { const m = treeMetrics(t); v += m.crownV; b += m.biomass; c += m.carbon; }
  return { crownV: v, biomass: b, carbon: c };
}

let trees = [], shown = [], sort = 'h'; // shown : cimes affichées en 3D (les 6000 plus hautes)
const rows = () => [...trees].sort((a, b) => b[sort] - a[sort]).slice(0, 15);

const bio = (n, area) => { const T = forestTotals(trees); return ` · volume de houppiers ${Math.round(T.crownV).toLocaleString('fr-FR')} m³ · biomasse aérienne estimée ${Math.round(T.biomass / 1000).toLocaleString('fr-FR')} t (${Math.round(T.biomass / 1000 / area)} t/ha) · carbone ${Math.round(T.carbon / 1000).toLocaleString('fr-FR')} t (ordre de grandeur)`; };

function render() {
  const s = state.store; if (!s) return;
  const n = trees.length, area = Math.PI * s.radius * s.radius / 1e4;
  const mean = n ? trees.reduce((p, t) => p + t.h, 0) / n : 0, crown = n ? trees.reduce((p, t) => p + t.r, 0) / n : 0;
  $('tr-info').textContent = n ? `${n.toLocaleString('fr-FR')} arbres · ${Math.round(n / area)} par hectare · hauteur moyenne ${fmtM(mean, 1)} · rayon de houppier moyen ${fmtM(crown, 1)}` + bio(n, area) : 'Aucun arbre détecté avec ces réglages.';
  const oz = s.origin[2], top = rows();
  $('tr-table').innerHTML = n ? `<tr><th>#</th><th>Hauteur</th><th>Houppier</th><th>Altitude</th><th>Biomasse</th></tr>` + top.map((t, i) => `<tr data-i="${i}"><td>${i + 1}</td><td>${fmtM(t.h, 1)}</td><td>${fmtM(t.r, 1)}</td><td>${fmtM(t.z + oz, 0)}</td><td>${Math.round(treeMetrics(t).biomass).toLocaleString('fr-FR')} kg</td></tr>`).join('') : '';
  for (const tr of $('tr-table').querySelectorAll('tr[data-i]')) tr.onclick = () => focusView(top[+tr.dataset.i]);
}

function go() {
  const s = state.store, g = state.ground;
  if (!s || !g) { $('tr-info').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; return; }
  $('tr-info').textContent = 'Calcul…';
  const token = state.loadToken;
  setTimeout(() => {
    if (token !== state.loadToken || !state.store) return; // la scène a changé entre-temps
    trees = detectTrees(s, g, { minH: +$('tr-minh').value }); shown = trees.length > 6000 ? trees.slice(0, 6000) : trees;
    render(); hooks.render();
  }, 30);
}

function layers(k) {
  if (!trees.length || !$('tr-show').checked) return [];
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
  return [new ScatterplotLayer({ id: 'trees', data: shown, getPosition: (t) => [t.x, t.y, t.z + 0.5], getFillColor: [255, 235, 60, 200], radiusUnits: 'pixels', getRadius: 2, modelMatrix: m })];
}

export function resetTrees() { trees = []; shown = []; if ($('tr-info')) { $('tr-info').textContent = ''; $('tr-table').innerHTML = ''; } }
export function initTrees() {
  hooks.layerProviders.push(layers);
  $('tr-go').onclick = go;
  $('tr-show').onchange = () => hooks.render();
  $('tr-sort').onchange = () => { sort = $('tr-sort').value; render(); };
}
