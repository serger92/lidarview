// Terrain constructible (indicatif) : note chaque emplacement de 0 à 1 d'après la pente, l'occupation du sol (bâti, arbres),
// le zonage du PLU, les servitudes et les risques. Logique pure, sans réseau.
export const SLOPE_OK = 8, SLOPE_MAX = 20;

// p : { slope (°), occupied (bool), zone ('U','AU','A','N'… ou ''), sup (bool), risk (bool) } → note entre 0 et 1
export function buildScore(p) {
  if (p.occupied || p.slope >= SLOPE_MAX) return 0;
  let s = p.slope <= SLOPE_OK ? 1 : 1 - (p.slope - SLOPE_OK) / (SLOPE_MAX - SLOPE_OK);
  if (p.zone === 'N' || p.zone === 'A') s *= 0.25; // inconstructible en règle générale
  if (p.sup) s *= 0.6;
  if (p.risk) s *= 0.3;
  return s;
}
// rouge → jaune → vert
export function scoreColor(s) {
  const t = Math.max(0, Math.min(1, s));
  return t < 0.5 ? [220, 60 + Math.round(t * 2 * 160), 50] : [220 - Math.round((t - 0.5) * 2 * 170), 220, 60];
}
export function scoreSummary(scores) {
  let good = 0, mid = 0, bad = 0, n = 0;
  for (const s of scores) { n++; if (s >= 0.7) good++; else if (s >= 0.3) mid++; else bad++; }
  return { n, good, mid, bad, share: n ? good / n : 0 };
}
