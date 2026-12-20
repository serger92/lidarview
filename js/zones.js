// Analyses de zone sur les grilles du sol et de la surface : pente et exposition, végétation, ligne de vue, montée d'eau. Logique pure.
import { pointInRing, ringBox } from './geom.js';
import { groundZ } from './ground.js';

const SECTORS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
export const aspectName = (deg) => SECTORS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

// Pente et orientation d'une cellule de la grille du sol (différences centrées) ; null si une voisine est vide
function cellSlope(g, cx, cy) {
  if (cx < 1 || cy < 1 || cx >= g.W - 1 || cy >= g.W - 1) return null;
  const z = g.z, k = cy * g.W + cx;
  const dzdx = (z[k + 1] - z[k - 1]) / (2 * g.cell), dzdy = (z[k + g.W] - z[k - g.W]) / (2 * g.cell);
  if (Number.isNaN(dzdx) || Number.isNaN(dzdy)) return null;
  const slope = (Math.atan(Math.hypot(dzdx, dzdy)) * 180) / Math.PI;
  // la pente descend dans la direction (−dz/dx, −dz/dy) ; l'orientation est ce cap, mesuré depuis le nord dans le sens horaire
  const aspect = ((Math.atan2(-dzdx, -dzdy) * 180) / Math.PI + 360) % 360;
  return { slope, aspect };
}

function forCellsInRing(g, ring, fn) {
  const { cell, N, W } = g, [x0, y0, x1, y1] = ringBox(ring);
  for (let cy = Math.max(0, Math.floor(y0 / cell) + N); cy <= Math.min(W - 1, Math.floor(y1 / cell) + N); cy++) {
    for (let cx = Math.max(0, Math.floor(x0 / cell) + N); cx <= Math.min(W - 1, Math.floor(x1 / cell) + N); cx++) {
      if (pointInRing((cx - N + 0.5) * cell, (cy - N + 0.5) * cell, ring)) fn(cx, cy);
    }
  }
}

// Rose des pentes : SVG des 8 secteurs d'orientation (parts de 0 à 1) ; le nord est en haut, chaque pétale pointe vers la direction où le terrain descend
export function roseSvg(sectors, size = 130) {
  const c = size / 2, R = c - 16, max = Math.max(...sectors, 1e-9), pts = [];
  for (let i = 0; i < 8; i++) {
    const a0 = ((i * 45 - 19) * Math.PI) / 180, a1 = ((i * 45 + 19) * Math.PI) / 180, r = Math.max(2, (R * Math.sqrt(sectors[i] / max)));
    const p = (a, rr) => `${(c + Math.sin(a) * rr).toFixed(1)},${(c - Math.cos(a) * rr).toFixed(1)}`;
    pts.push(`<path d="M${c},${c} L${p(a0, r)} L${p((a0 + a1) / 2, r * 1.04)} L${p(a1, r)} Z" fill="currentColor" opacity="${(0.35 + 0.65 * sectors[i] / max).toFixed(2)}"><title>${SECTORS[i]} : ${Math.round(sectors[i] * 100)} %</title></path>`);
  }
  const lab = SECTORS.map((s, i) => i % 2 ? '' : `<text x="${(c + Math.sin(i * Math.PI / 4) * (R + 10)).toFixed(1)}" y="${(c - Math.cos(i * Math.PI / 4) * (R + 10) + 4).toFixed(1)}" text-anchor="middle" font-size="10" fill="currentColor" opacity=".7">${s}</text>`).join('');
  return `<svg class="rose" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="Rose des pentes"><circle cx="${c}" cy="${c}" r="${R}" fill="none" stroke="currentColor" opacity=".25"/><circle cx="${c}" cy="${c}" r="${R / 2}" fill="none" stroke="currentColor" opacity=".15"/>${pts.join('')}${lab}</svg>`;
}

// Pente moyenne, orientation dominante et répartition des pentes du terrain dans un polygone (anneau en coordonnées relatives)
export function slopeStats(g, ring) {
  const a = g.cell * g.cell, bands = [0, 0, 0, 0]; // < 5°, 5–15°, 15–30°, > 30°
  const sectors = new Array(8).fill(0);
  let n = 0, sumSlope = 0, maxSlope = 0, area = 0, surface = 0, vx = 0, vy = 0, w = 0, zMin = Infinity, zMax = -Infinity;
  forCellsInRing(g, ring, (cx, cy) => {
    const z = g.z[cy * g.W + cx];
    if (!Number.isNaN(z)) { if (z < zMin) zMin = z; if (z > zMax) zMax = z; }
    const c = cellSlope(g, cx, cy);
    if (!c) return;
    n++; area += a; surface += a / Math.cos((c.slope * Math.PI) / 180);
    sumSlope += c.slope; if (c.slope > maxSlope) maxSlope = c.slope;
    bands[c.slope < 5 ? 0 : c.slope < 15 ? 1 : c.slope < 30 ? 2 : 3]++;
    if (c.slope >= 1) { // un terrain presque plat n'a pas d'orientation
      const r = (c.aspect * Math.PI) / 180;
      vx += Math.sin(r) * c.slope; vy += Math.cos(r) * c.slope; w += c.slope;
      sectors[Math.round(c.aspect / 45) % 8]++;
    }
  });
  const meanSlope = n ? sumSlope / n : 0;
  const aspect = w > 0 && Math.hypot(vx, vy) > 0 ? ((Math.atan2(vx, vy) * 180) / Math.PI + 360) % 360 : null;
  const sectorTotal = sectors.reduce((p, q) => p + q, 0);
  return {
    n, area, surface, meanSlope, maxSlope, aspect, coherence: w ? Math.hypot(vx, vy) / w : 0,
    bands: bands.map((b) => (n ? b / n : 0)), sectors: sectors.map((b) => (sectorTotal ? b / sectorTotal : 0)),
    zMin: Number.isFinite(zMin) ? zMin : NaN, zMax: Number.isFinite(zMax) ? zMax : NaN,
  };
}

// Végétation d'un polygone : couverture de canopée, hauteur moyenne, arbre le plus haut. s = nuage ; g = grille du sol.
// Un point de végétation (classes 3 à 5) compte comme canopée à partir de minH m au-dessus du sol. Grille de 2 m.
export function vegStats(s, g, ring, minH = 2, cell = 2) {
  const [x0, y0, x1, y1] = ringBox(ring);
  const w = Math.max(1, Math.ceil((x1 - x0) / cell)), h = Math.max(1, Math.ceil((y1 - y0) / cell));
  if (w * h > 6e6) return null;
  const top = new Float32Array(w * h).fill(-1); // hauteur maximale de végétation par cellule
  const counts = { 3: 0, 4: 0, 5: 0 };
  let tall = { h: 0, x: 0, y: 0, z: 0 }, nVeg = 0;
  for (let i = 0; i < s.n; i++) {
    const c = s.cls[i];
    if (c < 3 || c > 5) continue;
    const x = s.pos[3 * i], y = s.pos[3 * i + 1];
    if (x < x0 || x > x1 || y < y0 || y > y1 || !pointInRing(x, y, ring)) continue;
    counts[c]++; nVeg++;
    const hh = s.pos[3 * i + 2] - groundZ(g, x, y);
    if (hh < minH) continue;
    const k = Math.min(h - 1, Math.floor((y - y0) / cell)) * w + Math.min(w - 1, Math.floor((x - x0) / cell));
    if (hh > top[k]) top[k] = hh;
    if (hh > tall.h) tall = { h: hh, x, y, z: s.pos[3 * i + 2] };
  }
  let cells = 0, canopy = 0, sumH = 0;
  const hs = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (!pointInRing(x0 + (i + 0.5) * cell, y0 + (j + 0.5) * cell, ring)) continue;
    cells++;
    const v = top[j * w + i];
    if (v >= minH) { canopy++; sumH += v; hs.push(v); }
  }
  hs.sort((p, q) => p - q);
  return {
    area: cells * cell * cell, cover: cells ? canopy / cells : 0, meanHeight: canopy ? sumH / canopy : 0,
    p95: hs.length ? hs[Math.min(hs.length - 1, Math.floor(0.95 * hs.length))] : 0,
    tallest: tall, nVeg, counts, canopyArea: canopy * cell * cell,
  };
}

// Ligne de vue entre deux points : la surface (DSM) coupe-t-elle le segment œil → cible ?
// a, b : { x, y, z } relatifs ; ha, hb : hauteurs de l'œil et de la cible au-dessus de leur point. Renvoie le premier obstacle.
export function lineOfSight(dsm, a, b, ha = 1.7, hb = 1.7) {
  const { cell, N, W, z } = dsm, za = a.z + ha, zb = b.z + hb, D = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(2, Math.ceil(D / (cell / 2)));
  let first = null, worst = -Infinity;
  for (let j = 1; j < steps; j++) {
    const t = j / steps, d = t * D;
    if (d < cell * 1.5 || D - d < cell * 1.5) continue; // les cellules de départ et d'arrivée contiennent l'objet visé lui-même
    const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
    const cx = Math.floor(x / cell) + N, cy = Math.floor(y / cell) + N;
    if (cx < 0 || cy < 0 || cx >= W || cy >= W) continue;
    const over = z[cy * W + cx] - (za + (zb - za) * t); // > 0 : la surface dépasse la ligne
    if (over > worst) worst = over;
    if (!first && over > 0.3) first = { t, dist: d, x, y, z: z[cy * W + cx], over };
  }
  return { visible: !first, distance: D, distance3d: Math.hypot(D, zb - za), obstacle: first, margin: -worst, eyeZ: za, targetZ: zb };
}

// Cellules inondées par une eau au niveau `level` (altitude relative), propagée de proche en proche (4 voisins) depuis des cellules d'origine.
// seeds : indices de cellules (eau existante) ; à défaut, la cellule de sol la plus basse. Renvoie { mask, count }.
export function floodMask(g, level, seeds = []) {
  const { W, z } = g, mask = new Uint8Array(W * W), queue = [];
  const start = seeds.filter((k) => z[k] <= level);
  if (!start.length) { // pas d'eau dans la scène : on part du point le plus bas
    let lo = Infinity, at = -1;
    for (let k = 0; k < z.length; k++) if (z[k] < lo) { lo = z[k]; at = k; }
    if (at >= 0 && lo <= level) start.push(at);
  }
  for (const k of start) { if (!mask[k]) { mask[k] = 1; queue.push(k); } }
  let count = queue.length;
  for (let h = 0; h < queue.length; h++) {
    const k = queue[h], x = k % W;
    for (const d of [x > 0 ? -1 : 0, x < W - 1 ? 1 : 0, -W, W]) {
      if (!d) continue;
      const q = k + d;
      if (q < 0 || q >= z.length || mask[q] || !(z[q] <= level)) continue;
      mask[q] = 1; queue.push(q); count++;
    }
  }
  return { mask, count };
}

// Indices des cellules de la grille du sol qui contiennent des points « eau » (classe 9)
export function waterSeeds(s, g) {
  const seen = new Set();
  for (let i = 0; i < s.n; i++) {
    if (s.cls[i] !== 9) continue;
    const cx = Math.floor(s.pos[3 * i] / g.cell) + g.N, cy = Math.floor(s.pos[3 * i + 1] / g.cell) + g.N;
    if (cx >= 0 && cy >= 0 && cx < g.W && cy < g.W) seen.add(cy * g.W + cx);
  }
  return [...seen];
}
