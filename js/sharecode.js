// Encodage d'une scène dans une adresse (partage par lien). Logique pure.
const b64 = (s) => { let bin = ''; const b = new TextEncoder().encode(s); for (let i = 0; i < b.length; i += 8192) bin += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(bin); };
const b64u = (s) => b64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (t) => new TextDecoder().decode(Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

// Pures : encodent une scène (sans identifiants ni date) / la relisent en validant sa forme ; null si le lien est invalide.
export function encodeScene(sc) { const { id, date, ...rest } = sc; return b64u(JSON.stringify(rest)); }
const finite = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(v));
const SAFE_SOURCE = /^https:\/\/data\.geopf\.fr\//;
export function decodeScene(token) {
  try {
    const sc = JSON.parse(unb64(token));
    if (!sc || !Array.isArray(sc.tiles) || !sc.tiles.length || !sc.view || typeof sc.view !== 'object') return null;
    if (!sc.tiles.every((t) => t && typeof t.id === 'string' && /^[\w-]{1,40}$/.test(t.id) && finite(t.bbox, 4) && typeof t.source === 'string' && SAFE_SOURCE.test(t.source))) return null; // seules les dalles de l'IGN sont acceptées : un lien ne doit pas pouvoir faire télécharger autre chose
    if (sc.settings && typeof sc.settings === 'object') { const ok = {}; for (const [k, v] of Object.entries(sc.settings)) if (/^[\w-]{1,40}$/.test(k) && (typeof v === 'boolean' || Number.isFinite(v) || (typeof v === 'string' && v.length < 100))) ok[k] = v; sc.settings = ok; } else sc.settings = {};
    if (!Number.isFinite(sc.oz)) sc.oz = 0;
    if (sc.extras && typeof sc.extras === 'object' && !Array.isArray(sc.extras)) { for (const k of Object.keys(sc.extras)) if (!Array.isArray(sc.extras[k])) delete sc.extras[k]; } else delete sc.extras;
    return { ...sc, id: Date.now(), date: Date.now(), name: String(sc.name || 'Scène partagée').slice(0, 80) };
  } catch { return null; }
}

