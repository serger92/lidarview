// Sélection d'un bâtiment : tous les points « bâtiment » connectés au point cliqué (grille de 2 m, voisinage à 8 cellules). Logique pure.
import { pointInRing, ringArea, ringBox } from './geom.js';
const CELL = 2, OFF = 32768, BUILDING = 6;
const cache = new WeakMap(); // nuage → grille des points bâtiment (reconstruite quand le nuage change)

const key = (cx, cy) => (cx + OFF) * 65536 + (cy + OFF);

function gridOf(s) {
  let g = cache.get(s);
  if (g) return g;
  g = new Map();
  for (let i = 0; i < s.n; i++) {
    if (s.cls[i] !== BUILDING) continue;
    const k = key(Math.floor(s.pos[3 * i] / CELL), Math.floor(s.pos[3 * i + 1] / CELL));
    const a = g.get(k);
    if (a) a.push(i); else g.set(k, [i]);
  }
  cache.set(s, g);
  return g;
}

// Points « bâtiment » situés dans un anneau (coordonnées relatives, ex. emprise BD TOPO) : sépare des bâtiments mitoyens que la connexité fusionnerait
export function selectInRing(s, ring) {
  const g = gridOf(s), [x0, y0, x1, y1] = ringBox(ring);
  const indices = [];
  let zMin = Infinity, zMax = -Infinity;
  for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
    for (const i of g.get(key(cx, cy)) || []) {
      if (!pointInRing(s.pos[3 * i], s.pos[3 * i + 1], ring)) continue;
      indices.push(i);
      const z = s.pos[3 * i + 2];
      if (z < zMin) zMin = z; if (z > zMax) zMax = z;
    }
  }
  return { indices: Uint32Array.from(indices), cells: 0, area: ringArea(ring), zMin, zMax };
}

// Hauteur robuste d'un bâtiment : toit (90e centile des altitudes) − sol médian sous ses points. Les valeurs extrêmes (points mal classés) sont ignorées.
export function buildingHeight(zs, groundZs) {
  const q = (a, p) => { const b = Float64Array.from(a).sort(); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };
  const roof = q(zs, 0.9);
  return { roof, height: roof - q(groundZs, 0.5) };
}

// Renvoie { indices, cells, area, zMin, zMax } pour le bâtiment contenant le point `seed`, ou null si ce n'est pas un bâtiment
export function selectBuilding(s, seed, maxPoints = 500000) {
  if (s.cls[seed] !== BUILDING) return null;
  const g = gridOf(s);
  const sx = Math.floor(s.pos[3 * seed] / CELL), sy = Math.floor(s.pos[3 * seed + 1] / CELL);
  const seen = new Set([key(sx, sy)]), queue = [[sx, sy]], indices = [];
  let zMin = Infinity, zMax = -Infinity;
  for (let h = 0; h < queue.length && indices.length < maxPoints; h++) {
    const [cx, cy] = queue[h];
    for (const i of g.get(key(cx, cy)) || []) {
      indices.push(i);
      const z = s.pos[3 * i + 2];
      if (z < zMin) zMin = z; if (z > zMax) zMax = z;
    }
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if (!dx && !dy) continue;
      const k = key(cx + dx, cy + dy);
      if (!seen.has(k) && g.has(k)) { seen.add(k); queue.push([cx + dx, cy + dy]); }
    }
  }
  return { indices: Uint32Array.from(indices), cells: queue.length, area: queue.length * CELL * CELL, zMin, zMax };
}

// Tous les bâtiments d'un nuage : composantes connexes des points « bâtiment » (grille de 2 m). Pour chacun : hauteur robuste, toit, emprise, centre.
// groundAt(x, y) donne l'altitude du sol ; les composantes trop petites (bruit) sont ignorées.
export function listBuildings(s, groundAt, minPoints = 15, minArea = 16) {
  const g = gridOf(s), seen = new Set(), out = [];
  for (const [k0] of g) {
    if (seen.has(k0)) continue;
    seen.add(k0);
    const queue = [k0], idx = [];
    for (let h = 0; h < queue.length; h++) {
      const k = queue[h], cx = Math.floor(k / 65536) - OFF, cy = (k % 65536) - OFF;
      for (const i of g.get(k)) idx.push(i);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        if (!dx && !dy) continue;
        const q = key(cx + dx, cy + dy);
        if (!seen.has(q) && g.has(q)) { seen.add(q); queue.push(q); }
      }
    }
    const area = queue.length * CELL * CELL;
    if (idx.length < minPoints || area < minArea) continue;
    const step = Math.max(1, Math.floor(idx.length / 600)), zs = [], gs = [];
    let sx = 0, sy = 0;
    for (const i of idx) { sx += s.pos[3 * i]; sy += s.pos[3 * i + 1]; }
    for (let o = 0; o < idx.length; o += step) { const i = idx[o]; zs.push(s.pos[3 * i + 2]); gs.push(groundAt(s.pos[3 * i], s.pos[3 * i + 1])); }
    const { roof, height } = buildingHeight(zs, gs);
    out.push({ idx: Uint32Array.from(idx), height, roof, area, cx: sx / idx.length, cy: sy / idx.length });
  }
  return out;
}
