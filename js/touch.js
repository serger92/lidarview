// Écrans tactiles : bouton du dock qui choisit l'effet du glissement à un doigt dans la vue 3D (tourner ou déplacer).
// Le pincement (zoom) et la rotation à deux doigts sont activés dans controllerOptions() (render.js).
import { $ } from './util.js';
import { setDragMode, getDragMode } from './render.js';

export const isTouchScreen = () => matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;

function sync() {
  const b = $('btn-drag'), pan = getDragMode() === 'pan';
  b.setAttribute('aria-pressed', String(pan)); b.classList.toggle('active', pan);
}

export function initTouch() {
  const b = $('btn-drag'), shot = $('btn-shot'); // btn-shot n'est visible qu'en vue 3D (panel.js) : on suit son attribut hidden
  if (!b || !shot) return;
  b.onclick = () => { if (document.body.classList.contains('walking')) return; setDragMode(getDragMode() === 'pan' ? 'rotate' : 'pan'); sync(); };
  const show = () => {
    const in3d = !shot.hidden;
    if (!in3d && getDragMode() !== 'rotate') setDragMode('rotate'); // retour à la carte : le glissement tourne de nouveau la vue
    b.hidden = !(in3d && isTouchScreen());
    sync();
  };
  new MutationObserver(show).observe(shot, { attributes: true, attributeFilter: ['hidden'] });
  matchMedia('(pointer: coarse)').addEventListener?.('change', show); // tablette qu'on détache de son clavier, écran tactile branché
  show();
}
