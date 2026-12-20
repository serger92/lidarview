// Rapport imprimable : met en page la vue 3D, les statistiques et les analyses déjà calculées sur une page A4, puis ouvre l'impression (« Enregistrer en PDF »).
// Rien n'est exporté en fichier de données : c'est l'impression du navigateur.
import { $, status } from './util.js';
import { state } from './state.js';
import { tr } from './i18n.js';
import { showStats } from './terrainviz.js';
import { toneFilter } from './adv3d.js';

import { collect } from './reportdata.js';
export { collect };
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

function snapshot() {
  const src = state.deck?.canvas; if (!src) return '';
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d'), cs = getComputedStyle(document.documentElement), g = x.createLinearGradient(0, 0, 0, c.height);
  g.addColorStop(0, cs.getPropertyValue('--sky-top').trim() || '#0a0e1a'); g.addColorStop(0.7, cs.getPropertyValue('--sky-bottom').trim() || '#1b2334');
  x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
  state.deck.redraw('report');
  if (src.style.filter) x.filter = toneFilter().replace(/ ?url\([^)]*\)/, '');
  x.drawImage(src, 0, 0);
  return c.toDataURL('image/jpeg', 0.9);
}

export function buildReport() {
  const S = state.session, s = state.store; if (!S || !s) return false;
  showStats();
  const tiles = [...S.tiles.keys()].join(', '), when = new Date().toLocaleString(document.documentElement.lang || 'fr', { dateStyle: 'long', timeStyle: 'short' });
  const parts = collect((id) => $(id)?.textContent);
  $('report').innerHTML =
    `<h1>LidarView — ${esc(tr('Rapport de zone'))}</h1><p class="rp-meta">${esc(tr('Dalle(s)'))} : ${esc(tiles)} · ${esc(when)}</p>` +
    `<img alt="" src="${snapshot()}">` +
    `<h2>${esc(tr('Statistiques de la scène'))}</h2>${$('stats-out').innerHTML}` +
    parts.map(([t, v]) => `<h2>${esc(tr(t))}</h2><p>${esc(v)}</p>`).join('') +
    `<p class="rp-foot">${esc(tr('Données IGN LiDAR HD · Licence Ouverte'))}</p>`;
  return true;
}

export function initReport() {
  $('btn-report').onclick = () => {
    if (!buildReport()) { status('Charge d\'abord une dalle.'); return; }
    $('report').hidden = false;
    setTimeout(() => { window.print(); }, 150);
  };
  addEventListener('afterprint', () => { $('report').hidden = true; });
}
