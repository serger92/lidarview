// Mode présentation : plein écran, panneaux et barre masqués ; Échap (ou le bouton discret) pour revenir.
import { $ } from './util.js';

export const isPresenting = () => document.body.classList.contains('present');

export function setPresent(on) {
  document.body.classList.toggle('present', on);
  $('btn-present-exit').hidden = !on;
  if (on) document.documentElement.requestFullscreen?.().catch(() => {}); // sans plein écran possible, le mode reste actif dans la fenêtre
  else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  dispatchEvent(new Event('resize')); // le canvas et l'échelle s'adaptent à la nouvelle taille
}

export function initPresent() {
  $('btn-present').onclick = () => setPresent(true);
  $('btn-present-exit').onclick = () => setPresent(false);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && isPresenting() && !$('viewer').hidden && !e.target.matches?.('input, select, textarea')) setPresent(false); });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && isPresenting()) setPresent(false); }); // Échap natif quitte le plein écran
}
