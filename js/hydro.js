// Écoulement de l'eau sur la grille du sol : comblement des cuvettes (priority-flood), direction de plus forte pente (D8),
// chemin de l'eau vers l'aval et bassin versant amont d'une cellule. Logique pure.

// Tas binaire (clé = altitude) pour le comblement
class Heap {
  constructor(n) { this.k = new Float64Array(n); this.v = new Int32Array(n); this.n = 0; }
  push(key, val) {
    let i = this.n++;
    while (i > 0) { const p = (i - 1) >> 1; if (this.k[p] <= key) break; this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p; }
    this.k[i] = key; this.v[i] = val;
  }
  pop() {
    const out = this.v[0], key = this.k[--this.n], val = this.v[this.n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= this.n) break;
      if (c + 1 < this.n && this.k[c + 1] < this.k[c]) c++;
      if (this.k[c] >= key) break;
      this.k[i] = this.k[c]; this.v[i] = this.v[c]; i = c;
    }
    this.k[i] = key; this.v[i] = val;
    return out;
  }
}

const D8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

// g : grille du sol { cell, W, z } (NaN = pas de sol : plan d'eau ou vide, qui absorbe l'eau). Renvoie { W, cell, fz, recv, acc }.
// recv[k] = cellule voisine vers laquelle s'écoule k (−1 : sortie de la grille ou cellule sans données) ; acc[k] = nombre de cellules drainées par k (elle comprise).
export function flowField(g) {
  const { W, z, cell } = g, n = W * W, fz = Float64Array.from(z), closed = new Uint8Array(n), recv = new Int32Array(n).fill(-1);
  const heap = new Heap(n + 8), EPS = 1e-3;
  for (let k = 0; k < n; k++) {
    const x = k % W, y = (k / W) | 0;
    if (Number.isNaN(z[k])) { closed[k] = 1; heap.push(-1e9, k); } // les cellules sans sol sont des exutoires
    else if (x === 0 || y === 0 || x === W - 1 || y === W - 1) { closed[k] = 1; heap.push(z[k], k); }
  }
  while (heap.n) { // les cuvettes sont comblées jusqu'à leur point de débordement, avec une pente infime pour que l'eau sorte
    const k = heap.pop(), x = k % W, y = (k / W) | 0, base = Number.isNaN(fz[k]) ? -Infinity : fz[k];
    for (const d of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nx = x + d[0], ny = y + d[1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= W) continue;
      const q = ny * W + nx;
      if (closed[q]) continue;
      closed[q] = 1;
      fz[q] = Math.max(fz[q], base + EPS);
      heap.push(fz[q], q);
    }
  }
  for (let k = 0; k < n; k++) { // direction de plus forte pente parmi les 8 voisins
    const x = k % W, y = (k / W) | 0;
    if (Number.isNaN(z[k]) || x === 0 || y === 0 || x === W - 1 || y === W - 1) continue;
    let best = -1, bestS = 0;
    for (const [dx, dy] of D8) {
      const q = (y + dy) * W + x + dx;
      const s = Number.isNaN(z[q]) ? Infinity : (fz[k] - fz[q]) / (dx && dy ? Math.SQRT2 : 1);
      if (s > bestS) { bestS = s; best = q; }
    }
    recv[k] = best;
  }
  const order = Array.from({ length: n }, (_, i) => i).filter((k) => !Number.isNaN(z[k])).sort((a, b) => fz[b] - fz[a]);
  const acc = new Float32Array(n).fill(1); // cellules drainées, du haut vers le bas
  for (const k of order) if (recv[k] >= 0 && !Number.isNaN(z[recv[k]])) acc[recv[k]] += acc[k];
  return { W, cell, z, fz, recv, acc };
}

// Chemin de l'eau depuis la cellule k jusqu'à la sortie ; renvoie les indices de cellules (le dernier peut être une cellule sans sol : lac, vide)
export function flowPath(f, k, max = 20000) {
  const path = [k];
  while (path.length < max) {
    const q = f.recv[path[path.length - 1]];
    if (q < 0) break;
    path.push(q);
    if (Number.isNaN(f.z[q])) break;
  }
  return path;
}

// Bassin versant amont de la cellule k : toutes les cellules dont l'eau passe par k. Renvoie { cells: Int32Array, count }.
export function catchment(f, k) {
  const { W, recv } = f, n = W * W, start = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) if (recv[i] >= 0) start[recv[i] + 1]++;
  for (let i = 0; i < n; i++) start[i + 1] += start[i];
  const fill = start.slice(0, n), kids = new Int32Array(start[n]);
  for (let i = 0; i < n; i++) if (recv[i] >= 0) kids[fill[recv[i]]++] = i;
  const out = [k];
  for (let h = 0; h < out.length; h++) { const c = out[h]; for (let j = start[c]; j < start[c + 1]; j++) out.push(kids[j]); }
  return { cells: Int32Array.from(out), count: out.length };
}

// Champ d'écoulement mis en cache pour une grille de sol (le calcul est le plus coûteux de l'analyse)
const cache = new WeakMap();
export function flowOf(g) {
  let f = cache.get(g);
  if (!f) { f = flowField(g); cache.set(g, f); }
  return f;
}

// Cellules du réseau de ruissellement : celles qui drainent au moins minCells cellules (hors cellules sans sol)
export function streamCells(f, minCells) {
  const out = [];
  for (let k = 0; k < f.acc.length; k++) if (f.acc[k] >= minCells && !Number.isNaN(f.z[k])) out.push(k);
  return out;
}

// Cuvettes : profondeur de comblement par cellule (altitude après comblement − altitude du sol) et regroupement en cuvettes
// (voisines à 4, profondeur ≥ minDepth). Renvoie { depth, pits: [{ count, volume, maxDepth, k }] } trié par volume décroissant.
export function pits(f, minDepth = 0.3, minCells = 2) {
  const { W, z, fz, cell } = f, depth = new Float32Array(W * W), seen = new Uint8Array(W * W), list = [];
  for (let k = 0; k < depth.length; k++) if (!Number.isNaN(z[k])) { const d = fz[k] - z[k]; if (d >= minDepth) depth[k] = d; }
  for (let k0 = 0; k0 < depth.length; k0++) {
    if (!depth[k0] || seen[k0]) continue;
    const q = [k0]; seen[k0] = 1;
    let vol = 0, max = 0, at = k0;
    for (let h = 0; h < q.length; h++) {
      const k = q[h], x = k % W;
      vol += depth[k] * cell * cell;
      if (depth[k] > max) { max = depth[k]; at = k; }
      for (const d of [x > 0 ? -1 : 0, x < W - 1 ? 1 : 0, -W, W]) {
        if (!d) continue;
        const p = k + d;
        if (p >= 0 && p < depth.length && depth[p] && !seen[p]) { seen[p] = 1; q.push(p); }
      }
    }
    if (q.length >= minCells) list.push({ count: q.length, volume: vol, maxDepth: max, k: at });
    else for (const k of q) depth[k] = 0;
  }
  return { depth, pits: list.sort((a, b) => b.volume - a.volume) };
}
