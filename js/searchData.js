// Recherche de lieu : fusion des résultats du géocodeur (pure, testable).
export const KIND = { municipality: ['Commune', 13.5], street: ['Rue', 16], housenumber: ['Adresse', 17], poi: ['Lieu', 15], parcel: ['Parcelle', 17], territory: ['Territoire', 12] };

// Les 2 premières communes d'abord (« annecy » propose la ville avant ses rues), puis le reste ; doublons retirés ; `limit` résultats au plus
export function mergeResults(towns, all, limit = 7) {
  const seen = new Set(), out = [];
  for (const f of [...towns.slice(0, 2), ...all, ...towns.slice(2)]) {
    const key = f.properties.label;
    if (seen.has(key)) continue;
    seen.add(key);
    const [kind, zoom] = KIND[f.properties.type] || ['Lieu', 15];
    out.push({ label: key, kind, zoom, center: f.geometry.coordinates });
    if (out.length >= limit) break;
  }
  return out;
}
