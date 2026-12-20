// Statistiques d'usage locales : dalles ouvertes et temps passé en vue 3D. Tout reste dans ce navigateur (localStorage), rien n'est envoyé.
import { $ } from './util.js';

const KEY = 'usage';
export const emptyUsage = () => ({ opened: 0, seconds: 0, sessions: 0, tiles: {}, since: new Date().toISOString().slice(0, 10) });

export function recordOpen(u, label) { u.opened++; u.tiles[label] = (u.tiles[label] || 0) + 1; return u; }
export function addSeconds(u, s) { u.seconds += s; return u; }
export function topTile(u) {
  const e = Object.entries(u.tiles).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
  return e || null;
}
export function fmtDuration(sec) {
  sec = Math.round(sec);
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60), h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}

let usage = emptyUsage();
export const getUsage = () => usage;
function load() {
  try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o && typeof o === 'object') usage = { ...emptyUsage(), ...o, tiles: { ...(o.tiles || {}) } }; } catch { usage = emptyUsage(); }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(usage)); } catch { /* stockage plein ou indisponible */ } }
export function resetUsage() { usage = emptyUsage(); usage.sessions = 1; save(); }
export function noteTileOpened(label) { recordOpen(usage, label); save(); }

export function initUsage() {
  load(); usage.sessions++; save();
  let last = Date.now();
  setInterval(() => {
    const now = Date.now(), dt = Math.min(10, (now - last) / 1000); last = now;
    if (!document.hidden && $('viewer') && !$('viewer').hidden) addSeconds(usage, dt); // seulement quand la vue 3D est visible
  }, 5000);
  setInterval(save, 30000);
  addEventListener('pagehide', save);
}
