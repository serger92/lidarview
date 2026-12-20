// Mode nuit de la vue 3D : ciel sombre (qui teinte aussi la brume) et points atténués ; le choix est mémorisé.
import { $ } from './util.js';
import { state } from './state.js';
import { syncEdl } from './edl.js';

const KEY = 'night';

export function setNight(on) {
  document.documentElement.classList.toggle('night', on);
  $('night-on').checked = on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* stockage indisponible */ }
  syncEdl(); state.deck?.redraw('night'); // la couleur de brume suit celle du ciel
}

export function initNight() {
  let on = false;
  try { on = localStorage.getItem(KEY) === '1'; } catch { /* ignore */ }
  if (on) setNight(true);
  $('night-on').onchange = () => setNight($('night-on').checked);
}
