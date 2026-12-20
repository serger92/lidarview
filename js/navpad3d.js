// Navigation de la vue 3D : deux pavés (vue : zoom / inclinaison / rotation ; déplacement) et raccourcis clavier.
import { makePad } from './pad.js';
import { nudgeView, panView, homeView, topView, northUp, recenterView } from './render.js';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { makeCompass } from './compass.js';

const ORBIT = 20, TILT = 10, ZOOM = 0.5; // degrés / degrés / niveaux de zoom par clic
const KEY_MS = 140; // animation courte pour le clavier : les répétitions de touche s'enchaînent sans à-coup

let box = null, help = null, compass = null, raf = 0;

// Oriente le cadran d'après le cap de la caméra (rotation autour de la scène) : nord en haut = cap 0
function updateCompass() {
  raf = 0;
  const vp = state.deck?.getViewports?.()[0];
  if (!compass || !vp || !state.store || !box || box.hidden) return;
  compass.set(-(state.deck.viewManager.getViewState().rotationOrbit || 0));
}

export function initNavPad3D() {
  // Pavé « vue » 3 × 3 : [+] [▲] [−] / [◀] [⌂] [▶] / [⬒] [▼] [N]
  const viewPad = makePad([
    ['zoom-in', 'plus', 'Zoom avant (+)', () => nudgeView({ zoom: ZOOM })],
    ['tilt-up', 'up', 'Voir de plus haut (Maj + ↑)', () => nudgeView({ tilt: TILT })],
    ['zoom-out', 'minus', 'Zoom arrière (−)', () => nudgeView({ zoom: -ZOOM })],
    ['rot-left', 'left', 'Pivoter vers la gauche (Maj + ←)', () => nudgeView({ orbit: -ORBIT })],
    ['home', 'home', "Vue d'ensemble (H)", homeView, false],
    ['rot-right', 'right', 'Pivoter vers la droite (Maj + →)', () => nudgeView({ orbit: ORBIT })],
    ['top', 'top', 'Vue de dessus (T)', topView, false],
    ['tilt-down', 'down', 'Voir plus à plat (Maj + ↓)', () => nudgeView({ tilt: -TILT })],
    ['north', 'north', 'Nord en haut (N)', northUp, false],
  ], 'pad3d');

  // Pavé « déplacement » : flèches dans le sens de l'écran, centre = recentrer sur le nuage, ? = aide
  const panPad = makePad([
    ['help', 'help', 'Raccourcis clavier (?)', toggleHelp, false],
    ['pan-up', 'up', 'Déplacer vers le haut (↑)', () => panView(0, 1)],
    null,
    ['pan-left', 'left', 'Déplacer vers la gauche (←)', () => panView(-1, 0)],
    ['center', 'center', 'Recentrer sur le nuage (C)', recenterView, false],
    ['pan-right', 'right', 'Déplacer vers la droite (→)', () => panView(1, 0)],
    null,
    ['pan-down', 'down', 'Déplacer vers le bas (↓)', () => panView(0, -1)],
    null,
  ], 'pad3d');

  help = document.createElement('div');
  help.id = 'kbhelp'; help.className = 'glass'; help.hidden = true;
  help.innerHTML = '<b>Raccourcis clavier</b><table>' + [
    ['← ↑ → ↓', 'Déplacer'], ['Maj + ← →', 'Pivoter'], ['Maj + ↑ ↓', 'Incliner'], ['+ / −', 'Zoom'],
    ['T', 'Vue de dessus'], ['H', "Vue d'ensemble"], ['N', 'Nord en haut'], ['C', 'Recentrer'], ['?', 'Cette aide'],
  ].map(([k, v]) => `<tr><td><kbd>${k}</kbd></td><td>${v}</td></tr>`).join('') + '</table>';

  box = document.createElement('div');
  box.id = 'navpad3d'; box.hidden = true;
  compass = makeCompass(northUp, 'touche N');
  compass.el.classList.add('compass3d');
  box.append(compass.el, viewPad, panPad, help);
  hooks.viewListeners.push(() => { if (!raf) raf = requestAnimationFrame(updateCompass); });
  document.body.append(box);

  addEventListener('keydown', onKey);
}

function toggleHelp() { help.hidden = !help.hidden; }

function onKey(e) {
  if ($('viewer').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.matches?.('input, select, textarea, [contenteditable]')) return;
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  if (arrows[e.key]) {
    const [x, y] = arrows[e.key];
    if (e.shiftKey) nudgeView({ orbit: x * 5, tilt: y * 3, ms: KEY_MS }); // Maj : tourner autour de la scène
    else panView(x, y, KEY_MS);
  } else if (e.key === '+' || e.key === '=') nudgeView({ zoom: 0.25, ms: KEY_MS });
  else if (e.key === '-' || e.key === '_') nudgeView({ zoom: -0.25, ms: KEY_MS });
  else if (e.key === 't' || e.key === 'T') topView();
  else if (e.key === 'h' || e.key === 'H') homeView();
  else if (e.key === 'n' || e.key === 'N') northUp();
  else if (e.key === 'c' || e.key === 'C') recenterView();
  else if (e.key === '?') toggleHelp();
  else return;
  e.preventDefault();
}

export const showNavPad3D = (on) => { if (box) box.hidden = !on; if (!on && help) help.hidden = true; if (on) requestAnimationFrame(updateCompass); };
