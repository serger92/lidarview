// Partage par lien : la scène (dalles, vue, réglages, tracés) est encodée dans l'adresse (?scene=…). Rien n'est envoyé nulle part : le lien contient tout.
import { $, status } from './util.js';
import { state } from './state.js';
import { capture, openScene } from './scenes.js';

import { encodeScene, decodeScene } from './sharecode.js';
export { encodeScene, decodeScene };

export function shareUrl() {
  if (!state.session || !state.store) return null;
  const sc = capture(`${state.session.tiles.size > 1 ? state.session.tiles.size + ' dalles' : [...state.session.tiles.keys()][0]}`);
  return `${location.origin}${location.pathname}?scene=${encodeScene(sc)}`;
}

export async function copyShareLink() {
  let u; try { u = shareUrl(); } catch (e) { console.warn(e); status('Lien de partage impossible : la scène est trop volumineuse.'); return; }
  if (!u) { status('Charge d\'abord une dalle.'); return; }
  try { await navigator.clipboard.writeText(u); status(`Lien copié (${Math.round(u.length / 100) / 10} ko) : il rouvre cette vue exacte.`); }
  catch { prompt('Copie ce lien :', u); }
}

export function initShare() {
  $('btn-share').onclick = copyShareLink;
  const p = new URLSearchParams(location.search).get('scene');
  if (!p) return;
  history.replaceState(null, '', location.pathname + location.hash);
  const sc = decodeScene(p);
  if (!sc) { setTimeout(() => status('Lien de partage invalide.'), 1500); return; }
  localStorage.setItem('welcome-off', '1');
  setTimeout(() => openScene(sc), 2800); // après l'écran de démarrage
}
