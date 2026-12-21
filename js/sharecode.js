// Encodage d'une scène dans une adresse (partage par lien). Logique pure.
const b64 = (s) => { let bin = ''; const b = new TextEncoder().encode(s); for (let i = 0; i < b.length; i += 8192) bin += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(bin); };
const b64u = (s) => b64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (t) => new TextDecoder().decode(Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

// Pures : encodent une scène (sans identifiants ni date) / la relisent en validant sa forme ; null si le lien est invalide.
export function encodeScene(sc) { const { id, date, ...rest } = sc; return b64u(JSON.stringify(rest)); }
const finite = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(v));
const SAFE_SOURCE = /^https:\/\/data\.geopf\.fr\/[\w\-./%]+\.copc\.laz$/; // dalles de l'IGN seulement, sans paramètres ni « .. »
// Réglages qu'un lien peut modifier : les mêmes que ceux enregistrés avec une scène (jamais un élément quelconque de la page)
export const SHARE_SETTINGS = ['color', 'size-auto', 'size', 'edl-on', 'edl-strength', 'fog', 'zscale', 'detail', 'budget', 'osm-roads', 'osm-water', 'osm-rail', 'contours-on', 'contour-step'];
const MAX_TOKEN = 200000, MAX_TILES = 16, MAX_POINTS = 5000;
const VIEW_KEYS = ['target', 'rotationX', 'rotationOrbit', 'zoom', 'minZoom', 'maxZoom'];
const okPoints = (a) => Array.isArray(a) && a.length <= MAX_POINTS && a.every((p) => (Array.isArray(p) ? p : [p?.x, p?.y]).slice(0, 2).every(Number.isFinite) || (p && typeof p === 'object' && Object.values(p).every((v) => typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string')));
export function decodeScene(token) {
  try {
    if (typeof token !== 'string' || token.length > MAX_TOKEN) return null;
    const sc = JSON.parse(unb64(token));
    if (!sc || !Array.isArray(sc.tiles) || !sc.tiles.length || !sc.view || typeof sc.view !== 'object') return null;
    if (sc.tiles.length > MAX_TILES) return null;
    if (!sc.tiles.every((t) => t && typeof t.id === 'string' && /^[\w-]{1,40}$/.test(t.id) && finite(t.bbox, 4) && typeof t.source === 'string' && SAFE_SOURCE.test(t.source))) return null; // seules les dalles de l'IGN sont acceptées : un lien ne doit pas pouvoir faire télécharger autre chose
    if (sc.settings && typeof sc.settings === 'object') { const ok = {}; for (const [k, v] of Object.entries(sc.settings)) if (SHARE_SETTINGS.includes(k) && (typeof v === 'boolean' || Number.isFinite(v) || (typeof v === 'string' && v.length < 100))) ok[k] = v; sc.settings = ok; } else sc.settings = {};
    if (!Number.isFinite(sc.oz)) sc.oz = 0;
    { // vue : seulement les champs connus, avec des nombres (sinon la caméra se casse)
      const v = {}; for (const k of VIEW_KEYS) if (k in sc.view) v[k] = sc.view[k];
      if (v.target !== undefined && !(Array.isArray(v.target) && v.target.length <= 3 && v.target.every(Number.isFinite))) return null;
      for (const k of VIEW_KEYS.slice(1)) if (v[k] !== undefined && !Number.isFinite(v[k])) return null;
      sc.view = v;
    }
    sc.hidden = Array.isArray(sc.hidden) ? sc.hidden.filter(Number.isInteger).slice(0, 70) : [];
    if (sc.alt != null && !(Array.isArray(sc.alt) && sc.alt.length === 2 && sc.alt.every(Number.isFinite))) sc.alt = null;
    sc.tour = Array.isArray(sc.tour) ? sc.tour.slice(0, 50).map((s) => ({ name: String(s?.name ?? '').slice(0, 60), view: s?.view && typeof s.view === 'object' ? s.view : null })).filter((s) => s.view) : sc.tour;
    if (sc.extras && typeof sc.extras === 'object' && !Array.isArray(sc.extras)) { for (const k of Object.keys(sc.extras)) if (!okPoints(sc.extras[k])) delete sc.extras[k]; } else delete sc.extras;
    return { ...sc, id: Date.now(), date: Date.now(), name: String(sc.name || 'Scène partagée').slice(0, 80) };
  } catch { return null; }
}

