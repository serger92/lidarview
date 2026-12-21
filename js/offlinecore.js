// Préchargement des fonds de carte pour le hors ligne : calcul des tuiles d'une vue, sans accès au DOM ni au réseau.

const MAX_LAT = 85.0511;
export const MAX_PREFETCH = 240; // tuiles au plus par préchargement : on ménage le serveur de l'IGN
// Seule la Géoplateforme (données ouvertes) est préchargée : les serveurs d'OpenStreetMap, d'Esri ou d'OpenTopoMap demandent de ne pas télécharger en masse
export const prefetchable = (url) => { try { const u = new URL(url.replace(/\{[^}]*\}/g, '0')); return u.hostname === 'data.geopf.fr' && !/\{bbox/.test(url); } catch { return false; } };

export function tileXY(lon, lat, z) {
  const n = 2 ** z, la = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI / 180;
  const x = Math.floor(((lon + 180) / 360) * n), y = Math.floor(((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * n);
  return [Math.max(0, Math.min(n - 1, x)), Math.max(0, Math.min(n - 1, y))];
}
// bounds : { w, s, e, n } en degrés ; renvoie les tuiles { z, x, y } qui couvrent l'emprise
export function tilesIn(b, z) {
  const [x0, y1] = tileXY(b.w, b.s, z), [x1, y0] = tileXY(b.e, b.n, z), out = [];
  for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) out.push({ z, x, y });
  return out;
}
export const fillUrl = (tpl, t) => tpl.replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y);

// layers : [{ url, maxzoom }] ; extra : niveaux de zoom supplémentaires à précharger (pour pouvoir zoomer hors ligne)
// Renvoie { urls, zooms, skipped, truncated } ; les niveaux de détail sont retirés l'un après l'autre jusqu'à passer sous la limite
export function planPrefetch({ bounds, zoom, layers, extra = 2, limit = MAX_PREFETCH }) {
  const ok = layers.filter((l) => prefetchable(l.url)), skipped = layers.length - ok.length, z0 = Math.max(0, Math.floor(zoom));
  const build = (ex) => {
    const urls = new Set();
    for (const l of ok) for (let z = z0; z <= Math.min(z0 + ex, l.maxzoom ?? 18); z++) if (z <= (l.maxzoom ?? 18)) for (const t of tilesIn(bounds, z)) urls.add(fillUrl(l.url, t));
    return [...urls];
  };
  for (let ex = extra; ex >= 0; ex--) {
    const urls = build(ex);
    if (urls.length <= limit) return { urls, zooms: [z0, Math.min(z0 + ex, Math.max(z0, ...ok.map((l) => l.maxzoom ?? 18)))], skipped, truncated: false };
  }
  return { urls: build(0).slice(0, limit), zooms: [z0, z0], skipped, truncated: true };
}
