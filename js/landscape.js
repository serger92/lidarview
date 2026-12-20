// Paysage : exposition au vent, rugosité et types de surface, canopée, statistiques par parcelle. Logique pure sur une grille de cellules de 2 m.
import { fineGround, boxMean } from './relief.js';
import { gradients } from './terrainx.js';
import { pointInRing, ringArea, ringBox } from './geom.js';

const D2R = Math.PI / 180;
const NOISE = new Set([7, 18, 66]); // bruit bas, bruit haut, points virtuels
export const SURF = { water: 'Eau', building: 'Bâtiment', forest: 'Forêt', shrub: 'Arbustes et haies', rock: 'Roche ou éboulis', smooth: 'Surface lisse (route, pelouse)', grass: 'Prairie ou sol nu', other: 'Autre' };
export const SURF_COLOR = { water: [60, 130, 230], building: [200, 90, 80], forest: [30, 110, 50], shrub: [120, 180, 70], rock: [160, 150, 140], smooth: [120, 125, 135], grass: [215, 200, 110], other: [90, 90, 100] };

// Grille de cellules : pour chacune, le point le plus haut (altitude, classe), le sol (altitude interpolée) et la hauteur de végétation au-dessus du sol.
// Renvoie { cell, N, W, z (altitude du dessus), top (classe du dessus), gz (sol), veg (hauteur de végétation, −1 si aucune), n (points) }.
export function cellGrid(s, cell = 2) {
  const g = fineGround(s, cell, 10), { N, W } = g, z = new Float32Array(W * W).fill(NaN), top = new Uint8Array(W * W), veg = new Float32Array(W * W).fill(-1), n = new Uint16Array(W * W);
  for (let i = 0; i < s.n; i++) {
    const c = s.cls[i]; if (NOISE.has(c)) continue;
    const cx = Math.floor(s.pos[3 * i] / cell) + N, cy = Math.floor(s.pos[3 * i + 1] / cell) + N; if (cx < 0 || cy < 0 || cx >= W || cy >= W) continue;
    const k = cy * W + cx, v = s.pos[3 * i + 2]; if (n[k] < 65535) n[k]++;
    if (Number.isNaN(z[k]) || v > z[k]) { z[k] = v; top[k] = c; }
    if (c >= 3 && c <= 5 && !Number.isNaN(g.z[k])) { const h = v - g.z[k]; if (h > veg[k]) veg[k] = h; }
  }
  return { cell, N, W, z, top, gz: g.z, veg, n, radius: s.radius };
}

// Exposition au vent : pour un vent venant de azFrom (°, depuis le nord), angle d'horizon (°) du plus haut obstacle au vent dans maxDist m.
// Positif : la cellule est abritée (un relief ou un obstacle la précède) ; négatif : elle est exposée, au-dessus de ce qui la précède (crête, lisière).
export function windShelter(cg, azFrom, maxDist = 150) {
  const { W, cell, z } = cg, out = new Float32Array(W * W).fill(NaN), a = azFrom * D2R, dx = Math.sin(a), dy = Math.cos(a), R = Math.floor(maxDist / cell);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x, z0 = z[k]; if (Number.isNaN(z0)) continue;
    let best = -Infinity, bv = 0, br = 0; // la pente (v − z0) / r croît comme l'angle : un seul atan2 par cellule, sur l'obstacle retenu
    for (let r = 1; r <= R; r++) {
      const px = Math.round(x + dx * r), py = Math.round(y + dy * r); if (px < 0 || py < 0 || px >= W || py >= W) break;
      const v = z[py * W + px]; if (Number.isNaN(v)) continue;
      const t = (v - z0) / r; if (t > best) { best = t; bv = v; br = r; }
    }
    if (br) out[k] = Math.atan2(bv - z0, br * cell) / D2R;
  }
  return out;
}

// Rugosité : écart entre l'altitude du dessus d'une cellule et la moyenne de ses voisines (m). Faible sur une route ou un toit plat, forte sur un feuillage ou des blocs.
export function roughness(cg) {
  const m = boxMean({ W: cg.W, cell: cg.cell, z: cg.z }, cg.cell, 4), out = new Float32Array(cg.W * cg.W).fill(NaN);
  // écart moyen absolu local : moyenne de |z − moyenne 3×3| sur 3×3
  const d = new Float32Array(cg.W * cg.W).fill(NaN);
  for (let k = 0; k < d.length; k++) if (!Number.isNaN(cg.z[k]) && !Number.isNaN(m[k])) d[k] = Math.abs(cg.z[k] - m[k]);
  const sm = boxMean({ W: cg.W, cell: cg.cell, z: d }, cg.cell, 3);
  for (let k = 0; k < out.length; k++) if (!Number.isNaN(d[k])) out[k] = sm[k];
  return out;
}

// Pente du sol (°) par cellule de la grille
export function groundSlope(cg) {
  const gr = gradients({ W: cg.W, cell: cg.cell, z: cg.gz }), out = new Float32Array(cg.W * cg.W).fill(NaN);
  for (let k = 0; k < out.length; k++) if (!Number.isNaN(gr.dx[k])) out[k] = Math.atan(Math.hypot(gr.dx[k], gr.dy[k])) / D2R;
  return { slope: out, gr };
}

// Type de surface d'une cellule : classe du dessus, affinée par la pente et la rugosité pour distinguer roche, surface lisse et prairie
export function surfaceType(top, slope, rough) {
  if (top === 9) return 'water';
  if (top === 6) return 'building';
  if (top === 5) return 'forest';
  if (top === 3 || top === 4) return 'shrub';
  if (top === 2 || top === 1 || top === 0) {
    if (slope >= 35 && rough >= 0.35) return 'rock';
    if (slope < 8 && rough < 0.1) return 'smooth';
    return 'grass';
  }
  return 'other';
}

export function surfaceMap(cg) {
  const { slope, gr } = groundSlope(cg), rough = roughness(cg), out = new Array(cg.W * cg.W).fill(null);
  for (let k = 0; k < out.length; k++) if (!Number.isNaN(cg.z[k])) out[k] = surfaceType(cg.top[k], Number.isNaN(slope[k]) ? 0 : slope[k], Number.isNaN(rough[k]) ? 0 : rough[k]);
  return { type: out, rough, slope, gr };
}

// Canopée : couverture locale (part de cellules de végétation ≥ minH dans un rayon de radiusM) ; valeurs hors grille = NaN
export function canopyCover(cg, minH = 2, radiusM = 10) {
  const ind = new Float32Array(cg.W * cg.W).fill(NaN);
  for (let k = 0; k < ind.length; k++) if (!Number.isNaN(cg.z[k])) ind[k] = cg.veg[k] >= minH ? 1 : 0;
  return boxMean({ W: cg.W, cell: cg.cell, z: ind }, radiusM, 1);
}

export const CANOPY_CLASSES = [[2, 5, '2 à 5 m'], [5, 10, '5 à 10 m'], [10, 20, '10 à 20 m'], [20, Infinity, 'plus de 20 m']];
// Bilan de canopée sur la scène : couverture, hauteur moyenne et dominante, répartition par classe de hauteur
export function canopyStats(cg, minH = 2) {
  const hs = []; let area = 0;
  for (let k = 0; k < cg.z.length; k++) { if (Number.isNaN(cg.z[k])) continue; area++; if (cg.veg[k] >= minH) hs.push(cg.veg[k]); }
  hs.sort((a, b) => a - b);
  const q = (p) => (hs.length ? hs[Math.min(hs.length - 1, Math.floor(p * hs.length))] : 0), a = cg.cell * cg.cell;
  return { cover: area ? hs.length / area : 0, mean: hs.length ? hs.reduce((p, v) => p + v, 0) / hs.length : 0, dominant: q(0.95), area: area * a, canopyArea: hs.length * a, byClass: CANOPY_CLASSES.map(([lo, hi]) => hs.filter((v) => v >= lo && v < hi).length * a) };
}

// Statistiques d'une parcelle (anneau en coordonnées relatives) d'après les cellules dont le centre est à l'intérieur
export function parcelStats(cg, sm, ring) {
  const [x0, y0, x1, y1] = ringBox(ring), { cell, N, W } = cg;
  const cx0 = Math.max(0, Math.floor(x0 / cell) + N), cx1 = Math.min(W - 1, Math.floor(x1 / cell) + N), cy0 = Math.max(0, Math.floor(y0 / cell) + N), cy1 = Math.min(W - 1, Math.floor(y1 / cell) + N);
  const share = {}; let n = 0, pts = 0, zs = 0, zc = 0, ss = 0, sc = 0, vx = 0, vy = 0, canopy = 0, hSum = 0, hMax = 0;
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
    if (!pointInRing((cx - N + 0.5) * cell, (cy - N + 0.5) * cell, ring)) continue;
    const k = cy * W + cx; if (Number.isNaN(cg.z[k])) continue;
    n++; pts += cg.n[k]; const t = sm.type[k]; share[t] = (share[t] || 0) + 1;
    if (!Number.isNaN(cg.gz[k])) { zs += cg.gz[k]; zc++; }
    if (!Number.isNaN(sm.slope[k])) { ss += sm.slope[k]; sc++; if (sm.slope[k] > 2) { vx += -sm.gr.dx[k]; vy += -sm.gr.dy[k]; } }
    if (cg.veg[k] >= 2) { canopy++; hSum += cg.veg[k]; if (cg.veg[k] > hMax) hMax = cg.veg[k]; }
  }
  const area = ringArea(ring);
  return { area, cells: n, density: n ? pts / (n * cell * cell) : 0, altitude: zc ? zs / zc : NaN, slope: sc ? ss / sc : NaN, aspect: vx || vy ? (Math.atan2(vx, vy) / D2R + 360) % 360 : null, canopy: n ? canopy / n : 0, canopyMean: canopy ? hSum / canopy : 0, canopyMax: hMax, building: (share.building || 0) / (n || 1), buildingArea: (share.building || 0) * cell * cell, share: Object.fromEntries(Object.entries(share).map(([k, v]) => [k, v / (n || 1)])) };
}
