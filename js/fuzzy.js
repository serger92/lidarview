// Recherche approchée pour la palette de commandes. Logique pure.
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// Pure : score d'une commande pour une requête (sous-chaîne > mots dans le désordre > lettres dans l'ordre) ; 0 = exclue.
export function score(query, text) {
  const q = fold(query).trim(), t = fold(text); if (!q) return 1;
  const i = t.indexOf(q); if (i >= 0) return 100 - Math.min(i, 50) + (i === 0 ? 20 : 0);
  const words = q.split(/\s+/); if (words.every((w) => t.includes(w))) return 60;
  let k = 0; for (const c of t) if (c === q[k]) k++;
  return k === q.length ? 20 : 0;
}
// Score d'un élément { label, keys?, boost? } : son nom d'abord, puis ses mots proches (début de mot seulement, jamais lettre à lettre)
export function itemScore(query, it) {
  const s = score(query, it.label), words = fold(query).trim().split(/\s+/).filter(Boolean);
  let k = 0;
  if (it.keys && words.length) { const t = ' ' + fold(it.keys).replace(/[^a-z0-9]+/g, ' '); if (words.every((w) => t.includes(' ' + w))) k = 50; }
  const m = Math.max(s, k); return m ? m + (it.boost || 0) : 0;
}
// Les correspondances lettre à lettre (score faible) ne servent que s'il n'y a rien de mieux
export const rank = (query, items, max = 12) => {
  const r = items.map((it) => ({ it, s: itemScore(query, it) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  return (r.length && r[0].s >= 50 ? r.filter((x) => x.s >= 50) : r).slice(0, max).map((x) => x.it);
};

