// Historique des dernières dalles ouvertes (les 8 dernières, sans doublon), mémorisé dans ce navigateur.
import { $ } from './util.js';

const KEY = 'recent-tiles', MAX = 8;
export const recentKey = (tiles) => tiles.map((t) => t.id).sort().join('+');

// Ajoute (ou remonte en tête) une entrée { label, tiles: [{ id, source, bbox }] } ; renvoie la nouvelle liste
export function pushRecent(list, label, tiles, max = MAX) {
  const key = recentKey(tiles), entry = { key, label, tiles: tiles.map((t) => ({ id: t.id, source: t.source, bbox: t.bbox })) };
  return [entry, ...list.filter((e) => e.key !== key)].slice(0, max);
}
export function loadRecent() {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(a) ? a.filter((e) => e && typeof e.label === 'string' && Array.isArray(e.tiles) && e.tiles.length && e.tiles.every((t) => t && typeof t.id === 'string' && typeof t.source === 'string')).slice(0, MAX) : [];
  } catch { return []; }
}
function save(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* ignore */ } }

let openFn = null;
export function renderRecent() {
  const box = $('recent-list'), list = loadRecent();
  if (!box) return;
  $('recent-title').hidden = !list.length;
  box.replaceChildren(...list.map((e) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn recent-item'; b.textContent = e.label; b.title = e.tiles.length > 1 ? `${e.tiles.length} dalles` : e.tiles[0].id;
    b.onclick = () => openFn?.(e.tiles, e.label);
    return b;
  }));
}
export function rememberTiles(tiles, label) { save(pushRecent(loadRecent(), label, tiles)); renderRecent(); }
export function initRecent(open) { openFn = open; renderRecent(); }
