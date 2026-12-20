// Analyses sur les grilles du sol et de la surface (DSM) : volumes dans un polygone et visibilité depuis un point. Logique pure.
import { pointInRing, ringBox } from './geom.js';

// Volumes dans un polygone (anneau en coordonnées relatives) par rapport à une altitude de référence relative.
// above : terrain au-dessus du plan (remblai) ; below : sous le plan (déblai) ; objects : bâti et végétation au-dessus du sol.
export function polygonVolumes(g, dsm, ring, refZ) {
  const { cell, N, W } = g, a = cell * cell, [x0, y0, x1, y1] = ringBox(ring);
  let area = 0, above = 0, below = 0, objects = 0, cells = 0, missing = 0;
  const grounds = [];
  for (let cy = Math.max(0, Math.floor(y0 / cell) + N); cy <= Math.min(W - 1, Math.floor(y1 / cell) + N); cy++) {
    for (let cx = Math.max(0, Math.floor(x0 / cell) + N); cx <= Math.min(W - 1, Math.floor(x1 / cell) + N); cx++) {
      if (!pointInRing((cx - N + 0.5) * cell, (cy - N + 0.5) * cell, ring)) continue;
      cells++;
      const k = cy * W + cx, zg = g.z[k];
      if (Number.isNaN(zg)) { missing++; continue; }
      area += a; grounds.push(zg);
      if (zg > refZ) above += (zg - refZ) * a; else below += (refZ - zg) * a;
      if (dsm) objects += Math.max(0, dsm.z[k] - zg) * a;
    }
  }
  grounds.sort((p, q) => p - q);
  return { area, above, below, net: above - below, objects, cells, missing, groundMin: grounds[0], groundMedian: grounds[grounds.length >> 1], groundMax: grounds[grounds.length - 1] };
}

// Surface visible depuis un observateur (ox, oy, eyeZ relatifs) dans un rayon R : chaque cellule du DSM est visible si aucune cellule
// intermédiaire n'est vue sous un angle plus élevé que la cellule visée.
export function viewshed(dsm, ox, oy, eyeZ, R) {
  const { cell, N, W, z } = dsm, uo = ox / cell + N, vo = oy / cell + N, rc = R / cell;
  const vis = new Uint8Array(W * W);
  let visible = 0, total = 0;
  for (let cy = Math.max(0, Math.floor(vo - rc)); cy <= Math.min(W - 1, Math.ceil(vo + rc)); cy++) {
    for (let cx = Math.max(0, Math.floor(uo - rc)); cx <= Math.min(W - 1, Math.ceil(uo + rc)); cx++) {
      const du = cx + 0.5 - uo, dv = cy + 0.5 - vo, d = Math.hypot(du, dv);
      if (d > rc) continue;
      total++;
      if (d < 1) { vis[cy * W + cx] = 1; visible++; continue; } // la cellule de l'observateur
      const target = (z[cy * W + cx] - eyeZ) / (d * cell), steps = Math.ceil(d);
      let ok = true;
      for (let j = 1; j < steps; j++) {
        const t = j / steps, ix = Math.floor(uo + du * t), iy = Math.floor(vo + dv * t);
        if (ix < 0 || iy < 0 || ix >= W || iy >= W) break;
        if ((z[iy * W + ix] - eyeZ) / (t * d * cell) > target + 1e-6) { ok = false; break; }
      }
      if (ok) { vis[cy * W + cx] = 1; visible++; }
    }
  }
  return { vis, visible, total };
}
