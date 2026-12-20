// Noms de lieux (toponymie BD TOPO de l'IGN) : normalisation, importance, dédoublonnage et choix des étiquettes sans chevauchement. Logique pure, sans réseau ni interface.

// Familles proposées dans le panneau
export const FAMILIES = ['place', 'relief', 'water', 'local'];
// Importance d'un genre : 0 = le plus important
export const RANK = { village: 0, summit: 1, pass: 2, lake: 2, quarter: 3, stream: 3, hamlet: 4, relief: 5, water: 5, locality: 6 };
const FAMILY = { village: 'place', quarter: 'place', hamlet: 'place', summit: 'relief', pass: 'relief', relief: 'relief', lake: 'water', stream: 'water', water: 'water', locality: 'local' };
export const rankOf = (kind) => RANK[kind] ?? 9;
export const familyOf = (kind) => FAMILY[kind] || null;

const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const SUMMIT = /^(sommet|pic|aiguille|mont|montagne|volcan|dome|puy|tete)/, PASS = /^(col|pas|breche|port)\b/, LAKE = /^(lac|etang|retenue|reservoir|plan d'eau|mare|lagune)/;

// Genre d'un toponyme d'après sa classe et sa nature BD TOPO ; null : pas un nom de lieu (voie, équipement, bâtiment…)
export function kindOf(classe, nature) {
  const c = plain(classe), n = plain(nature);
  if (c === 'commune' || n === 'chef-lieu' || n === 'commune') return 'village'; // absent de la couche « toponymie » sur les emprises vues : le village vient de l'importance, voir normalize
  if (c === "zone d'habitation") return n === 'quartier' ? 'quarter' : n === 'lieu-dit habite' || n === '' ? 'hamlet' : null; // châteaux, moulins, ruines… : écartés
  if (c === 'lieu-dit non habite') return 'locality';
  if (c === 'detail orographique') return SUMMIT.test(n) ? 'summit' : PASS.test(n) ? 'pass' : 'relief';
  if (c === "cours d'eau") return 'stream';
  if (c === "plan d'eau") return 'lake';
  if (c === 'detail hydrographique' || c === 'surface hydrographique') return /^(feu|citerne|lavoir)/.test(n) ? null : LAKE.test(n) ? 'lake' : 'water'; // feux de navigation, citernes, lavoirs : pas des lieux d'eau
  return null;
}

// « col du dôme » → « Col du Dôme » : la BD TOPO livre les graphies en minuscules
const SMALL = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'à', 'au', 'aux', 'en', 'et', 'sur', 'sous', 'lès', 'lez', 'ès', 'd', 'l']);
const cap = (w) => (w ? w[0].toLocaleUpperCase('fr') + w.slice(1) : w);
export function titleCase(s) {
  let first = true;
  return String(s ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr').replace(/[^\s\-'’]+/g, (w) => { const keep = !first && SMALL.has(w); first = false; return keep ? w : cap(w); });
}

// Point représentatif d'une géométrie GeoJSON (point, ou moyenne des sommets pour une ligne ou une surface)
export function anchor(geom) {
  if (!geom?.coordinates) return null;
  let sx = 0, sy = 0, n = 0;
  const walk = (c) => { if (typeof c[0] === 'number') { sx += c[0]; sy += c[1]; n++; } else for (const d of c) walk(d); };
  walk(geom.coordinates);
  return n && Number.isFinite(sx + sy) ? [sx / n, sy / n] : null;
}

// Entités WFS (Lambert-93) → [{ name, kind, fam, rank, imp, x, y }], x et y relatifs à l'origine du nuage.
// imp : importance BD TOPO de la zone d'habitation (1 = la plus forte, 9 = inconnue), posée par toponyms.js ; un lieu habité d'importance 1 ou 2 est un village
export function normalize(features, origin = [0, 0]) {
  const out = [];
  for (const f of features || []) {
    const p = f.properties || {}, kind = kindOf(p.classe_de_l_objet, p.nature_de_l_objet), name = titleCase(p.graphie_du_toponyme), a = anchor(f.geometry);
    if (!kind || !name || !a) continue;
    const imp = +p.importance || 9, k2 = kind === 'hamlet' && imp <= 2 ? 'village' : kind;
    out.push({ name, kind: k2, fam: FAMILY[k2], rank: rankOf(k2), imp, x: a[0] - origin[0], y: a[1] - origin[1] });
  }
  return out;
}

// Du plus important au moins important ; à rang égal, l'importance BD TOPO, puis le nom le plus court et l'ordre alphabétique (résultat stable)
export const byImportance = (a, b) => a.rank - b.rank || (a.imp ?? 9) - (b.imp ?? 9) || a.name.length - b.name.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || a.x - b.x || a.y - b.y;

// Parcourt la liste par importance et ne garde un élément que si `clash(e, gardé)` est faux pour tous les éléments gardés à moins de `dist`
function sieve(list, dist, max, clash) {
  const kept = [], grid = new Map(), cell = Math.max(dist, 1e-6), key = (i, j) => i + ',' + j;
  for (const e of [...list].sort(byImportance)) {
    if (kept.length >= max) break;
    const ci = Math.floor(e.x / cell), cj = Math.floor(e.y / cell);
    let hit = false;
    for (let i = ci - 1; i <= ci + 1 && !hit; i++) for (let j = cj - 1; j <= cj + 1 && !hit; j++) for (const q of grid.get(key(i, j)) || []) if (Math.hypot(q.x - e.x, q.y - e.y) < dist && clash(e, q)) { hit = true; break; }
    if (hit) continue;
    kept.push(e);
    const k = key(ci, cj); grid.has(k) ? grid.get(k).push(e) : grid.set(k, [e]);
  }
  return kept;
}

// Même nom à moins de `dist` mètres (toponyme répété en limite de dalle, lieu-dit et sommet homonymes) : on garde le plus important
export const dedupe = (list, dist = 150) => sieve(list, dist, Infinity, (a, b) => plain(a.name) === plain(b.name));

// Au plus `max` étiquettes, aucune à moins de `step` mètres (au sol) d'une plus importante
export const select = (list, step, max = 40) => sieve(list, Math.max(step, 0), max, () => true);

// Pas (m) et nombre maximal d'étiquettes selon la largeur de la scène et la densité choisie
export const DENSITY = { low: [5, 16], normal: [8, 40], high: [13, 90] };
export function densityParams(size, level = 'normal') {
  const [div, max] = DENSITY[level] || DENSITY.normal;
  return { step: Math.max(20, size / div), max };
}

// Taille du texte (pixels) selon l'importance
export const sizeOf = (rank) => (rank <= 0 ? 17 : rank <= 2 ? 15 : rank <= 4 ? 13 : 12);

// Chaîne complète : familles cochées, emprise carrée de demi-côté `half` autour de l'origine, dédoublonnage, choix
export function pickLabels(list, { families = FAMILIES, half = Infinity, size = 1000, level = 'normal', near = 150 } = {}) {
  const fam = new Set(families), inside = list.filter((e) => fam.has(e.fam) && Math.abs(e.x) <= half && Math.abs(e.y) <= half), uniq = dedupe(inside, near), { step, max } = densityParams(size, level);
  return { total: uniq.length, labels: select(uniq, step, max) };
}
