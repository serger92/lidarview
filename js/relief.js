// Relief local (LRM) : grille fine du sol dont on retire la forme générale du terrain pour ne garder que les petites bosses et creux
// (talus, murets, anciens chemins, fosses) souvent invisibles sous les arbres. Logique pure.

// Grille fine d'altitude du sol (moyenne des points « sol » par cellule), petits trous comblés par les voisines. NaN = pas de sol.
export function fineGround(s, cell = 1, passes = 10) {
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
  for (let p = 0; p < passes; p++) {
    const nz = z.slice();
    for (let y = 1; y < W - 1; y++) for (let x = 1; x < W - 1; x++) {
      const k = y * W + x;
      if (!Number.isNaN(z[k])) continue;
      let a = 0, c = 0;
      for (const d of [-1, 1, -W, W]) { const v = z[k + d]; if (!Number.isNaN(v)) { a += v; c++; } }
      if (c >= 2) nz[k] = a / c; // au moins deux voisines : on ne prolonge pas un bord
    }
    z.set(nz);
  }
  return { cell, N, W, z };
}

// Moyenne des altitudes valides dans une fenêtre carrée de rayon radiusM (image intégrale : coût indépendant du rayon) ; NaN si moins de minCount cellules valides
export function boxMean(g, radiusM, minCount = 9) {
  const { W, z, cell } = g, r = Math.max(1, Math.round(radiusM / cell)), S = W + 1;
  const sum = new Float64Array(S * S), cnt = new Int32Array(S * S);
  for (let y = 0; y < W; y++) {
    let rs = 0, rc = 0;
    for (let x = 0; x < W; x++) {
      const v = z[y * W + x];
      if (!Number.isNaN(v)) { rs += v; rc++; }
      sum[(y + 1) * S + x + 1] = sum[y * S + x + 1] + rs;
      cnt[(y + 1) * S + x + 1] = cnt[y * S + x + 1] + rc;
    }
  }
  const out = new Float32Array(W * W).fill(NaN);
  for (let y = 0; y < W; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(W, y + r + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
      const c = cnt[y1 * S + x1] - cnt[y0 * S + x1] - cnt[y1 * S + x0] + cnt[y0 * S + x0];
      if (c >= minCount) out[y * W + x] = (sum[y1 * S + x1] - sum[y0 * S + x1] - sum[y1 * S + x0] + sum[y0 * S + x0]) / c;
    }
  }
  return out;
}

// Relief local = altitude (lissée sur smoothM pour atténuer le bruit du relevé sous les arbres) − moyenne sur la fenêtre de rayon radiusM.
// Seules les cellules avec du sol sont renvoyées (NaN ailleurs).
export function localRelief(g, radiusM, smoothM = 0) {
  const large = boxMean(g, radiusM), small = smoothM > 0 ? boxMean(g, smoothM, 1) : g.z, out = new Float32Array(g.W * g.W).fill(NaN);
  for (let k = 0; k < out.length; k++) if (!Number.isNaN(g.z[k]) && !Number.isNaN(large[k])) out[k] = small[k] - large[k];
  return out;
}
