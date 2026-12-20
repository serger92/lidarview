// Bouton pour masquer / afficher la boussole (carte et vue 3D) ; le choix est mémorisé.
import { $ } from './util.js';

const KEY = 'compass-hidden';

export function setCompassHidden(hidden) {
  document.body.classList.toggle('no-compass', hidden);
  const b = $('btn-compass');
  b.setAttribute('aria-pressed', String(!hidden)); b.classList.toggle('active', !hidden);
  try { localStorage.setItem(KEY, hidden ? '1' : '0'); } catch { /* stockage indisponible */ }
}

export function initCompassToggle() {
  let hidden = false;
  try { hidden = localStorage.getItem(KEY) === '1'; } catch { /* ignore */ }
  setCompassHidden(hidden);
  $('btn-compass').onclick = () => setCompassHidden(!document.body.classList.contains('no-compass'));
}
