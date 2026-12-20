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
export const rank = (query, items, max = 12) => items.map((it) => ({ it, s: score(query, it.label) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, max).map((x) => x.it);

