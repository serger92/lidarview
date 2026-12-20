// Mode « ouvrir dans Google Maps » (carte 2D et vue 3D) : le bouton épingle arme un clic qui ouvre le point choisi dans un nouvel onglet.
// Les coordonnées ne sont envoyées à Google qu'à ce moment-là.
import { $, status } from './util.js';

let on = false, before = '';
export const gmapsOn = () => on;

export function setGmaps(want) {
  if (want === on) return;
  on = want;
  $('btn-gmaps').classList.toggle('active', on); $('btn-gmaps').setAttribute('aria-pressed', on);
  document.body.classList.toggle('gmaps-mode', on);
  if (on) { before = $('status').textContent; status('Clique un point pour l\'ouvrir dans Google Maps (Échap pour annuler).'); }
  else if ($('status').textContent.startsWith('Clique un point pour l')) status(before);
}

export function openGoogleMaps(lat, lng) {
  window.open(`https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`, '_blank', 'noopener');
  setTimeout(() => setGmaps(false), 0); // après les autres gestionnaires de clic, qui doivent encore voir le mode actif
}

export function initGmaps() {
  $('btn-gmaps').onclick = () => setGmaps(!on);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && on) setGmaps(false); });
}
