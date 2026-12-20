// Stéréo 3D : la scène est dessinée deux fois, vue par l'œil gauche et par l'œil droit (caméra pivotée de ± l'écart autour du point visé),
// puis composée sur un calque au-dessus de la vue : anaglyphe rouge/cyan (lunettes) ou côte à côte. L'interaction reste celle de la vue dessous.
import { $ } from './util.js';
import { state } from './state.js';

// Pure : angles de cap des deux yeux pour un cap central et un écart total en degrés
export const eyeOrbits = (orbit, gap) => [orbit - gap / 2, orbit + gap / 2];

let raf = 0, last = '', busy = false, layer = null, tmpL = null, tmpR = null;

function mkCanvas() { const c = document.createElement('canvas'); return c; }

function frame() {
  raf = requestAnimationFrame(frame);
  const deck = state.deck, mode = $('stereo-mode').value;
  if (!deck || busy || $('viewer').hidden) return;
  const vs = deck.viewManager?.getViewState?.();
  if (!vs) return;
  const key = JSON.stringify([vs.target, vs.zoom, vs.rotationX, vs.rotationOrbit, state.shown?.version, mode, $('stereo-gap').value, deck.width, deck.height, $('color').value]);
  if (key === last) return;
  last = key; busy = true;
  try { compose(deck, vs, mode); } finally { busy = false; }
}

function compose(deck, vs, mode) {
  const src = deck.canvas, W = src.width, H = src.height, gap = +$('stereo-gap').value;
  const keep = { target: vs.target, zoom: vs.zoom, rotationX: vs.rotationX, rotationOrbit: vs.rotationOrbit, minZoom: vs.minZoom, maxZoom: vs.maxZoom };
  const grab = (cv, orbit) => {
    deck.setProps({ initialViewState: { ...keep, rotationOrbit: orbit } });
    deck.redraw('stereo');
    cv.width = W; cv.height = H;
    cv.getContext('2d').drawImage(src, 0, 0);
  };
  const [oL, oR] = eyeOrbits(vs.rotationOrbit || 0, gap);
  grab(tmpL, oL); grab(tmpR, oR);
  deck.setProps({ initialViewState: keep }); deck.redraw('stereo'); // la vue d'origine redevient celle de la caméra
  layer.width = W; layer.height = H;
  const g = layer.getContext('2d');
  g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  if (mode === 'anaglyph') {
    for (const [cv, col] of [[tmpL, '#f00'], [tmpR, '#0ff']]) { // chaque œil ne garde que sa composante de couleur
      const c = cv.getContext('2d'); c.globalCompositeOperation = 'multiply'; c.fillStyle = col; c.fillRect(0, 0, W, H);
    }
    g.globalCompositeOperation = 'lighter'; g.drawImage(tmpL, 0, 0); g.drawImage(tmpR, 0, 0);
  } else {
    g.drawImage(tmpL, 0, 0, W, H, 0, 0, W / 2, H); g.drawImage(tmpR, 0, 0, W, H, W / 2, 0, W / 2, H);
  }
}

function setMode() {
  const mode = $('stereo-mode').value, on = mode !== 'off';
  $('stereo-row').hidden = !on;
  layer.hidden = !on; last = '';
  cancelAnimationFrame(raf); raf = 0;
  if (on) raf = requestAnimationFrame(frame);
}

export const stereoOn = () => $('stereo-mode').value !== 'off';
export function resetStereo() { if (stereoOn()) { $('stereo-mode').value = 'off'; setMode(); } }

export function initStereo() {
  layer = mkCanvas(); layer.id = 'stereo-layer'; layer.hidden = true; $('viewer').appendChild(layer);
  tmpL = mkCanvas(); tmpR = mkCanvas();
  $('stereo-mode').onchange = setMode;
  $('stereo-gap').oninput = () => { last = ''; };
}
