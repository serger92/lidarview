// Points aberrants : altitudes absurdes (jusqu'à ±21 000 km dans certains fichiers) qui écrasent les échelles de couleur et la vue.
// Les bornes viennent des centiles de l'altitude, élargies d'une marge généreuse : le relief réel, même très accidenté, n'est jamais touché.

// Bornes d'altitude plausibles { lo, hi } pour pos (x, y, z entrelacés), n points ; échantillonne au plus `max` points
let scratch = new Float64Array(0); // tampon de tri réutilisé d'un appel à l'autre (zBounds tourne à chaque reconstruction du nuage)
export function zBounds(pos, n, max = 200000) {
  if (!n) return { lo: -Infinity, hi: Infinity };
  const step = Math.max(1, Math.floor(n / max)), cap = Math.ceil(n / step); let m = 0;
  if (scratch.length < cap) scratch = new Float64Array(cap);
  for (let i = 0; i < n; i += step) { const z = pos[3 * i + 2]; if (Number.isFinite(z)) scratch[m++] = z; }
  if (!m) return { lo: -Infinity, hi: Infinity };
  const zs = scratch.subarray(0, m).sort(); // tri numérique natif d'un tableau typé : dix fois plus rapide qu'un tableau ordinaire trié avec comparateur, mêmes centiles
  const q = (p) => zs[Math.min(m - 1, Math.floor(p * m))], p1 = q(0.0005), p2 = q(0.9995), margin = Math.max(60, 0.5 * (p2 - p1));
  return { lo: p1 - margin, hi: p2 + margin };
}

// Nombre de points hors bornes et étendue des points restants
export function scanOutliers(pos, n, b) {
  let out = 0, lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { const z = pos[3 * i + 2]; if (!(z >= b.lo && z <= b.hi)) { out++; continue; } if (z < lo) lo = z; if (z > hi) hi = z; }
  return { out, lo, hi };
}

// Applique (ou retire) le filtre sur le nuage : zLo / zHi servent au masque, zMin / zMax aux échelles et à la vue
export function applyOutliers(s, on) {
  if (!s) return;
  s.rawMin ??= s.zMin; s.rawMax ??= s.zMax;
  const b = zBounds(s.pos, s.n), r = scanOutliers(s.pos, s.n, b);
  s.nOut = r.out; s.zLo = b.lo; s.zHi = b.hi;
  if (on && r.out && Number.isFinite(r.lo)) { s.zMin = Math.max(s.rawMin, r.lo); s.zMax = Math.min(s.rawMax, r.hi); }
  else { s.zMin = s.rawMin; s.zMax = s.rawMax; }
}

// ---------- Points isolés en l'air (oiseaux, drones, bruit) ----------
// Voxels de taille adaptée à la densité (3 × l'espacement moyen) : un point non-sol, seul dans son voxel et sans voisin sur les six faces, est isolé.
// Pendant le chargement progressif l'espacement est grand, donc la taille du voxel aussi : on ne confond pas un niveau grossier avec du bruit.
const SKIP = new Set([2, 6, 9, 17]);
export function findIsolated(pos, cls, n, radius) {
  const iso = new Uint8Array(n); if (n < 1000 || !(radius > 0)) return { iso, count: 0, vox: 0 };
  const dens = n / (4 * radius * radius), vox = Math.max(4, Math.min(40, 3 / Math.sqrt(dens))), O = 2048, M = 4096;
  const key = (a, b, c) => ((a + O) * M + (b + O)) * M + (c + O), cnt = new Map();
  const cell = (i) => [Math.floor(pos[3 * i] / vox), Math.floor(pos[3 * i + 1] / vox), Math.floor(pos[3 * i + 2] / vox)];
  const inside = (a, b, c) => a >= -O + 1 && a < O - 1 && b >= -O + 1 && b < O - 1 && c >= -O + 1 && c < O - 1; // hors de cette plage les clés se chevaucheraient : ces points sont à des kilomètres de tout, donc isolés d'office
  for (let i = 0; i < n; i++) { const [a, b, c] = cell(i); if (!inside(a, b, c)) continue; const k = key(a, b, c); cnt.set(k, (cnt.get(k) || 0) + 1); }
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (SKIP.has(cls[i])) continue;
    const [a, b, c] = cell(i);
    if (!inside(a, b, c)) { iso[i] = 1; count++; continue; }
    if (cnt.get(key(a, b, c)) > 1) continue;
    if ((cnt.get(key(a + 1, b, c)) || 0) + (cnt.get(key(a - 1, b, c)) || 0) + (cnt.get(key(a, b + 1, c)) || 0) + (cnt.get(key(a, b - 1, c)) || 0) + (cnt.get(key(a, b, c + 1)) || 0) + (cnt.get(key(a, b, c - 1)) || 0) > 0) continue;
    iso[i] = 1; count++;
  }
  return { iso, count, vox };
}

let cache = { session: null, n: 0, iso: null, count: 0 };
export const isoCache = () => cache;
export function resetIsolated() { cache = { session: null, n: 0, iso: null, count: 0 }; }
export function updateIsolated(s, session) {
  if (!s || cache.session === session && cache.n === s.n) return false;
  const r = findIsolated(s.pos, s.cls, s.n, s.radius);
  cache = { session, n: s.n, iso: r.iso, count: r.count };
  return true;
}
