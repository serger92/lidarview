// Statistiques d'ensemble du nuage chargé : effectifs par classe, altitudes, emprise et densité. Logique pure.

// s : { n, pos, cls, origin, radius } ; renvoie { n, area, density, zMin, zMax, groundMean, classes: [{ c, n, frac }] triées par effectif }
export function sceneStats(s, cell = 4) {
  const counts = new Map(), N = Math.ceil(s.radius / cell) + 2, W = 2 * N, occ = new Uint8Array(W * W), oz = s.origin[2];
  let zMin = Infinity, zMax = -Infinity, gSum = 0, gN = 0, area = 0;
  for (let i = 0; i < s.n; i++) {
    const c = s.cls[i], z = s.pos[3 * i + 2];
    counts.set(c, (counts.get(c) || 0) + 1);
    if (z < zMin) zMin = z; if (z > zMax) zMax = z;
    if (c === 2) { gSum += z; gN++; }
    const cx = Math.floor(s.pos[3 * i] / cell) + N, cy = Math.floor(s.pos[3 * i + 1] / cell) + N;
    if (cx >= 0 && cy >= 0 && cx < W && cy < W && !occ[cy * W + cx]) { occ[cy * W + cx] = 1; area += cell * cell; }
  }
  const classes = [...counts].map(([c, n]) => ({ c, n, frac: s.n ? n / s.n : 0 })).sort((a, b) => b.n - a.n);
  return { n: s.n, area, density: area ? s.n / area : 0, zMin: s.n ? zMin + oz : NaN, zMax: s.n ? zMax + oz : NaN, groundMean: gN ? gSum / gN + oz : NaN, classes };
}
