// Grille d'altitude du sol (moyenne des points « sol » par cellule), utilisée pour draper tracés et bâtiments.
export function buildGround(s, cell = 4) {
  const N = Math.ceil(s.radius / cell) + 2, W = 2 * N;
  const sum = new Float32Array(W * W), cnt = new Uint16Array(W * W);
  for (let i = 0; i < s.n; i++) {
    if (s.cls[i] !== 2) continue;
    const cx = Math.floor(s.pos[3 * i] / cell) + N, cy = Math.floor(s.pos[3 * i + 1] / cell) + N;
    if (cx < 0 || cy < 0 || cx >= W || cy >= W) continue;
    sum[cy * W + cx] += s.pos[3 * i + 2]; cnt[cy * W + cx]++;
  }
  const z = new Float32Array(W * W).fill(NaN);
  for (let k = 0; k < z.length; k++) if (cnt[k]) z[k] = sum[k] / cnt[k];
  for (let pass = 0; pass < 6; pass++) { // comble les trous (bâtiments, végétation) par les voisins
    const nz = z.slice();
    for (let y = 1; y < W - 1; y++) for (let x = 1; x < W - 1; x++) {
      if (!Number.isNaN(z[y * W + x])) continue;
      let a = 0, c = 0;
      for (const d of [-1, 1, -W, W]) { const v = z[y * W + x + d]; if (!Number.isNaN(v)) { a += v; c++; } }
      if (c) nz[y * W + x] = a / c;
    }
    z.set(nz);
  }
  return { cell, N, W, z, fallback: s.zMin };
}

export const groundZ = (g, x, y) => {
  const cx = Math.floor(x / g.cell) + g.N, cy = Math.floor(y / g.cell) + g.N;
  const v = cx >= 0 && cy >= 0 && cx < g.W && cy < g.W ? g.z[cy * g.W + cx] : NaN;
  return Number.isNaN(v) ? g.fallback : v;
};

// Pente du terrain (degrés) sous le point (x, y), par différences centrées sur la grille du sol
export function slopeAt(g, x, y) {
  const cx = Math.floor(x / g.cell) + g.N, cy = Math.floor(y / g.cell) + g.N;
  if (cx < 1 || cy < 1 || cx >= g.W - 1 || cy >= g.W - 1) return 0;
  const z = g.z, k = cy * g.W + cx;
  const dzdx = (z[k + 1] - z[k - 1]) / (2 * g.cell), dzdy = (z[k + g.W] - z[k - g.W]) / (2 * g.cell);
  if (Number.isNaN(dzdx) || Number.isNaN(dzdy)) return 0;
  return (Math.atan(Math.hypot(dzdx, dzdy)) * 180) / Math.PI;
}
