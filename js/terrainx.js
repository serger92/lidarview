// Détections du terrain, logique pure sur les grilles : ombrage multidirectionnel et ouverture du ciel (archéologie),
// anomalies de relief, lignes électriques, parois raides et indice d'humidité topographique.
import { groundZ } from './ground.js';
import { localRelief } from './relief.js';
import { flowField } from './hydro.js';

const D2R = Math.PI / 180;

// Gradient de Horn (3×3) d'une grille { W, cell, z } : { dx, dy } en m/m (est, nord) ; NaN si une cellule voisine manque
export function gradients(g) {
  const { W, cell, z } = g, dx = new Float32Array(W * W).fill(NaN), dy = new Float32Array(W * W).fill(NaN);
  for (let y = 1; y < W - 1; y++) for (let x = 1; x < W - 1; x++) {
    const k = y * W + x, a = z[k - W - 1], b = z[k - W], c = z[k - W + 1], d = z[k - 1], f = z[k + 1], gg = z[k + W - 1], h = z[k + W], i = z[k + W + 1];
    const gx = (c + 2 * f + i - (a + 2 * d + gg)) / (8 * cell), gy = (gg + 2 * h + i - (a + 2 * b + c)) / (8 * cell);
    if (Number.isNaN(gx) || Number.isNaN(gy)) continue;
    dx[k] = gx; dy[k] = gy;
  }
  return { dx, dy };
}

// Pente (°) par cellule
export function slopeGrid(g, gr = gradients(g)) {
  const out = new Float32Array(g.W * g.W);
  for (let k = 0; k < out.length; k++) out[k] = Number.isNaN(gr.dx[k]) ? NaN : Math.atan(Math.hypot(gr.dx[k], gr.dy[k])) / D2R;
  return out;
}

// Ombrage (0..1) pour une lumière d'azimut az et d'élévation el (°) ; zf exagère le relief pour faire ressortir les micro-reliefs
export function hillshade(g, az, el, zf = 1, gr = gradients(g)) {
  const a = az * D2R, e = el * D2R, lx = Math.sin(a) * Math.cos(e), ly = Math.cos(a) * Math.cos(e), lz = Math.sin(e), out = new Float32Array(g.W * g.W);
  for (let k = 0; k < out.length; k++) {
    if (Number.isNaN(gr.dx[k])) { out[k] = NaN; continue; }
    const gx = gr.dx[k] * zf, gy = gr.dy[k] * zf, n = Math.hypot(gx, gy, 1);
    out[k] = Math.max(0, (-gx * lx - gy * ly + lz) / n);
  }
  return out;
}

// Ouverture du ciel (SVF, 0..1) : 1 − moyenne des sinus de l'angle d'horizon sur 8 directions, jusqu'à radiusM. Un creux ou un fossé en cache une partie.
export function skyViewFactor(g, radiusM = 10) {
  const { W, cell, z } = g, R = Math.max(2, Math.round(radiusM / cell)), out = new Float32Array(W * W).fill(NaN);
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x, z0 = z[k]; if (Number.isNaN(z0)) continue;
    let sum = 0;
    for (const [dx, dy] of dirs) {
      let best = 0;
      for (let r = 1; r <= R; r++) {
        const px = x + dx * r, py = y + dy * r; if (px < 0 || py < 0 || px >= W || py >= W) break;
        const v = z[py * W + px]; if (Number.isNaN(v)) continue;
        const ang = Math.atan2(v - z0, r * cell * (dx && dy ? Math.SQRT2 : 1)); if (ang > best) best = ang;
      }
      sum += Math.sin(best);
    }
    out[k] = 1 - sum / 8;
  }
  return out;
}

// Composantes connexes (8 voisins) des cellules satisfaisant test(k). Renvoie [Int32Array de cellules].
export function components(W, test, minCells = 1, maxCells = Infinity) {
  const n = W * W, seen = new Uint8Array(n), out = [];
  for (let k0 = 0; k0 < n; k0++) {
    if (seen[k0] || !test(k0)) continue;
    const q = [k0]; seen[k0] = 1;
    for (let h = 0; h < q.length; h++) {
      const k = q[h], x = k % W, y = (k / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const px = x + dx, py = y + dy; if (px < 0 || py < 0 || px >= W || py >= W) continue;
        const p = py * W + px; if (!seen[p] && test(p)) { seen[p] = 1; q.push(p); }
      }
    }
    if (q.length >= minCells && q.length <= maxCells) out.push(Int32Array.from(q));
  }
  return out;
}

// Forme d'une composante : centre, longueur (m), allongement, azimut du grand axe (° depuis le nord, 0..180)
export function shapeOf(cells, W, N, cell) {
  let sx = 0, sy = 0; const n = cells.length;
  for (const k of cells) { sx += k % W; sy += (k / W) | 0; }
  const mx = sx / n, my = sy / n; let cxx = 0, cyy = 0, cxy = 0;
  for (const k of cells) { const dx = (k % W) - mx, dy = ((k / W) | 0) - my; cxx += dx * dx; cyy += dy * dy; cxy += dx * dy; }
  cxx /= n; cyy /= n; cxy /= n;
  const tr = cxx + cyy, det = cxx * cyy - cxy * cxy, disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det)), l1 = tr / 2 + disc, l2 = Math.max(1e-6, tr / 2 - disc);
  const th = 0.5 * Math.atan2(2 * cxy, cxx - cyy); // angle du grand axe depuis l'axe x (est), antihoraire
  return { x: (mx - N + 0.5) * cell, y: (my - N + 0.5) * cell, length: 4 * Math.sqrt(l1) * cell, elong: Math.sqrt(l1 / l2), azimuth: ((90 - th / D2R) % 180 + 180) % 180 };
}

export const ANOMALY_KINDS = { 'pos-lin': 'Talus, levée ou muret', 'pos-round': 'Tertre ou butte', 'neg-lin': 'Fossé ou chemin creux', 'neg-round': 'Fosse ou cuvette' };

// Anomalies de micro-relief : zones où le sol s'écarte de plus de `t` m de sa moyenne locale (relief local sur radiusM).
// Renvoie [{ kind, x, y, area, length, relief, azimuth, cells }] triées par importance ; les zones minuscules ou immenses (relief naturel) sont écartées.
export function reliefAnomalies(g, { radiusM = 10, t = 0.25, minCells = 6, maxArea = 4000, maxRelief = 2 } = {}) {
  const L = localRelief(g, radiusM, 2 * g.cell), out = [], maxCells = maxArea / (g.cell * g.cell);
  for (const sign of [1, -1]) {
    for (const cells of components(g.W, (k) => sign * L[k] > t, minCells, maxCells)) {
      const sh = shapeOf(cells, g.W, g.N, g.cell);
      let peak = 0, mean = 0; for (const k of cells) { const v = sign * L[k]; mean += v; if (v > peak) peak = v; }
      if (peak > maxRelief) continue; // au-delà de ~2 m : bâtiment, mur ou escarpement naturel, pas un micro-relief
      const lin = sh.elong >= 3 && sh.length >= 6;
      out.push({ kind: `${sign > 0 ? 'pos' : 'neg'}-${lin ? 'lin' : 'round'}`, x: sh.x, y: sh.y, area: cells.length * g.cell * g.cell, length: sh.length, relief: peak, mean: mean / cells.length, azimuth: sh.azimuth, cells });
    }
  }
  return out.sort((a, b) => b.relief * Math.sqrt(b.area) - a.relief * Math.sqrt(a.area));
}

// ---------- Lignes électriques ----------
// Cherche des alignements de points aériens fins (câbles) et des pylônes. s : nuage (pos relatives, cls, n, radius) ; g : grille du sol.
// Les points candidats : classes non classé / sursol / divers, 5 à 80 m au-dessus du sol, dans des cellules de 2 m peu garnies et isolées (pas de feuillage).
export function detectPowerLines(s, g, { minLen = 40, cell = 2, hMin = 5, hMax = 80 } = {}) {
  const N = Math.ceil(s.radius / cell) + 2, W = 2 * N, cnt = new Uint16Array(W * W), hs = new Float32Array(W * W), hmax = new Float32Array(W * W).fill(-1e9), hmin = new Float32Array(W * W).fill(1e9), zs = new Float32Array(W * W);
  for (let i = 0; i < s.n; i++) {
    const c = s.cls[i]; if (c !== 1 && c !== 64 && c !== 67) continue;
    const x = s.pos[3 * i], y = s.pos[3 * i + 1], h = s.pos[3 * i + 2] - groundZ(g, x, y); if (h < hMin || h > hMax) continue;
    const cx = Math.floor(x / cell) + N, cy = Math.floor(y / cell) + N; if (cx < 0 || cy < 0 || cx >= W || cy >= W) continue;
    const k = cy * W + cx; cnt[k]++; hs[k] += h; zs[k] += s.pos[3 * i + 2]; if (h > hmax[k]) hmax[k] = h; if (h < hmin[k]) hmin[k] = h;
  }
  // cellules « fil » : peu de points, hauteur étroite, et voisinage 5×5 peu occupé
  const wire = [];
  for (let cy = 2; cy < W - 2; cy++) for (let cx = 2; cx < W - 2; cx++) {
    const k = cy * W + cx; if (!cnt[k] || cnt[k] > 30 || hmax[k] - hmin[k] > 3) continue;
    let occ = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (cnt[k + dy * W + dx]) occ++;
    if (occ <= 12) wire.push({ x: (cx - N + 0.5) * cell, y: (cy - N + 0.5) * cell, z: zs[k] / cnt[k], h: hs[k] / cnt[k], k });
  }
  const lines = [], left = new Set(wire.map((_, i) => i)), NT = 180, RB = Math.ceil((2 * s.radius * Math.SQRT2) / cell) + 4;
  const cs = Array.from({ length: NT }, (_, t) => Math.cos((t * Math.PI) / NT)), sn = Array.from({ length: NT }, (_, t) => Math.sin((t * Math.PI) / NT));
  for (let iter = 0; iter < 25 && left.size >= minLen / cell; iter++) {
    const acc = new Uint16Array(NT * RB);
    for (const i of left) { const w = wire[i]; for (let t = 0; t < NT; t++) acc[t * RB + Math.round((w.x * cs[t] + w.y * sn[t]) / cell) + (RB >> 1)]++; }
    let best = 0, bi = 0; for (let j = 0; j < acc.length; j++) if (acc[j] > best) { best = acc[j]; bi = j; }
    if (best < minLen / cell / 2) break;
    const t = Math.floor(bi / RB), rho = ((bi % RB) - (RB >> 1)) * cell, ux = -sn[t], uy = cs[t]; // direction le long de la ligne
    const inl = [...left].filter((i) => Math.abs(wire[i].x * cs[t] + wire[i].y * sn[t] - rho) <= cell * 1.5).map((i) => ({ i, a: wire[i].x * ux + wire[i].y * uy })).sort((p, q) => p.a - q.a);
    let run = [];
    const flush = () => {
      if (run.length >= 2 && run[run.length - 1].a - run[0].a >= minLen && run.length >= (run[run.length - 1].a - run[0].a) / (cell * 4)) {
        const pts = run.map((r) => wire[r.i]), n = pts.length, ma = run.reduce((p, r) => p + r.a, 0) / n, mz = pts.reduce((p, q) => p + q.z, 0) / n;
        let num = 0, den = 0; run.forEach((r, j) => { num += (r.a - ma) * (pts[j].z - mz); den += (r.a - ma) ** 2; });
        const sl = den ? num / den : 0, a0 = run[0].a, a1 = run[n - 1].a, perp = rho; // position sur la droite : p = a·u + rho·(cos, sin)
        const P = (a) => [a * ux + perp * cs[t], a * uy + perp * sn[t]];
        lines.push({ a: P(a0), b: P(a1), za: mz + sl * (a0 - ma), zb: mz + sl * (a1 - ma), length: a1 - a0, height: pts.reduce((p, q) => p + q.h, 0) / n, n });
      }
      for (const r of run) left.delete(r.i);
      run = [];
    };
    for (const p of inl) { if (run.length && p.a - run[run.length - 1].a > 15) flush(); run.push(p); }
    flush();
    for (const p of inl) left.delete(p.i); // même sans ligne retenue, ces cellules ne sont plus candidates
  }
  // pylônes : cellules étroites mais hautes (points sur plusieurs mètres de hauteur) à moins de 6 m d'une ligne
  const pylons = [];
  for (let k = 0; k < cnt.length; k++) {
    if (cnt[k] < 6 || hmax[k] - hmin[k] < 6) continue;
    const x = ((k % W) - N + 0.5) * cell, y = (Math.floor(k / W) - N + 0.5) * cell;
    if (!lines.some((l) => { const dx = l.b[0] - l.a[0], dy = l.b[1] - l.a[1], u = Math.max(0, Math.min(1, ((x - l.a[0]) * dx + (y - l.a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - (l.a[0] + u * dx), y - (l.a[1] + u * dy)) < 6; })) continue;
    if (pylons.some((p) => Math.hypot(p.x - x, p.y - y) < 8)) continue;
    pylons.push({ x, y, h: hmax[k], z: zs[k] / cnt[k] });
  }
  return { lines: lines.sort((a, b) => b.length - a.length), pylons };
}

// ---------- Parois raides ----------
// Composantes de cellules du sol de pente ≥ minSlope (°) : hauteur, pente moyenne, orientation (sens de la descente), largeur. Triées par hauteur.
export function findCliffs(g, { minSlope = 55, minHeight = 3, minCells = 8 } = {}) {
  const sl = slopeGrid(g), gr = gradients(g), out = [];
  for (const cells of components(g.W, (k) => sl[k] >= minSlope, minCells)) {
    let zmin = Infinity, zmax = -Infinity, ssum = 0, vx = 0, vy = 0, area = 0;
    for (const k of cells) {
      const z = g.z[k]; if (z < zmin) zmin = z; if (z > zmax) zmax = z; ssum += sl[k];
      area += (g.cell * g.cell) / Math.cos(sl[k] * D2R); vx += -gr.dx[k]; vy += -gr.dy[k];
    }
    if (zmax - zmin < minHeight) continue;
    const sh = shapeOf(cells, g.W, g.N, g.cell);
    out.push({ x: sh.x, y: sh.y, z: (zmin + zmax) / 2, height: zmax - zmin, zmin, zmax, slope: ssum / cells.length, aspect: (Math.atan2(vx, vy) / D2R + 360) % 360, length: sh.length, area, cells });
  }
  return out.sort((a, b) => b.height - a.height);
}

// ---------- Humidité topographique ----------
// TWI = ln(a / tan β) : a = aire drainée par unité de largeur de pente (m), β = pente. Valeurs fortes : creux et bas de versant où l'eau s'accumule.
export function twiGrid(g, f = flowField(g)) {
  const sl = slopeGrid(g), out = new Float32Array(g.W * g.W).fill(NaN);
  for (let k = 0; k < out.length; k++) {
    if (Number.isNaN(sl[k]) || Number.isNaN(g.z[k])) continue;
    out[k] = Math.log((f.acc[k] * g.cell) / Math.max(Math.tan(sl[k] * D2R), 0.01));
  }
  return out;
}

// Seuil au centile p (0..1) des valeurs valides
export function percentile(a, p) {
  const v = []; for (const x of a) if (!Number.isNaN(x)) v.push(x);
  if (!v.length) return NaN;
  v.sort((x, y) => x - y); return v[Math.min(v.length - 1, Math.floor(p * v.length))];
}
