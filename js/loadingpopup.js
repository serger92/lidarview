// Fenêtre d'attente affichée pendant le chargement d'un nuage LiDAR HD (les dalles sont lourdes : de quelques secondes à une minute).
// Elle ne bloque pas l'interface, se ferme toute seule quand la vue est complète et peut être masquée définitivement.
import { $ } from './util.js';

const KEY = 'loadpop-off';
let hiddenForNow = false;

export const popupDisabled = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

export function showLoadingPopup() {
  hiddenForNow = false;
  if (popupDisabled()) return;
  $('loadpop-bar').style.width = '3%';
  $('loadpop').hidden = false;
}

export function hideLoadingPopup() { $('loadpop').hidden = true; }

// Avancement 0..1 (même valeur que la barre en haut de l'écran)
export function popupProgress(r) {
  if ($('loadpop').hidden) return;
  $('loadpop-bar').style.width = Math.round(Math.min(Math.max(r, 0.03), 1) * 100) + '%';
}

export function initLoadingPopup() {
  $('loadpop-close').onclick = () => { hiddenForNow = true; hideLoadingPopup(); };
  $('loadpop-never').onchange = () => { try { localStorage.setItem(KEY, $('loadpop-never').checked ? '1' : '0'); } catch { /* stockage indisponible */ } };
  $('loadpop-never').checked = popupDisabled();
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('loadpop').hidden) { hiddenForNow = true; hideLoadingPopup(); } });
}

