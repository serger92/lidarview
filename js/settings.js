// Réglages mémorisés entre deux sessions (localStorage) : couleur, taille, EDL, relief, détail, budget, tracés, contours, fond et couches de la carte.
import { $ } from './util.js';
import { map } from './map.js';

const KEY = 'lidarhd.settings';
const IDS = ['color', 'size-auto', 'size', 'edl-on', 'edl-strength', 'fog', 'zscale', 'detail', 'budget', 'vec-source', 'osm-roads', 'osm-water', 'osm-rail', 'contours-on', 'contour-step', 'base'];
const layerBoxes = () => [...document.querySelectorAll('#maplayers [data-layer]')];

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
let timer = 0;
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const s = {};
    for (const id of IDS) { const el = $(id); s[id] = el.type === 'checkbox' ? el.checked : el.value; }
    for (const c of layerBoxes()) s['layer:' + c.dataset.layer] = c.checked;
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* stockage plein : tant pis */ }
  }, 300);
}

// Applique une valeur à un contrôle en déclenchant les mêmes événements que l'utilisateur
export function setControl(id, value) {
  const el = $(id);
  if (!el || value === undefined || value === null) return;
  if (el.type === 'checkbox') el.checked = !!value; else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

export function initSettings() {
  const s = read();
  for (const id of IDS) if (id in s && id !== 'base') setControl(id, s[id]); // le fond de carte attend le chargement du style, comme les couches
  const layers = layerBoxes().filter((c) => 'layer:' + c.dataset.layer in s);
  const applyLayers = () => {
    if ('base' in s) setControl('base', s.base);
    layers.forEach((c) => { c.checked = !!s['layer:' + c.dataset.layer]; c.dispatchEvent(new Event('change', { bubbles: true })); });
  };
  if (layers.length || 'base' in s) (map.isStyleLoaded() ? applyLayers() : map.once('style.load', applyLayers)); // la carte doit avoir chargé son style
  document.addEventListener('input', (e) => { if (IDS.includes(e.target.id)) save(); });
  document.addEventListener('change', (e) => { if (e.detail?.auto) return; if (IDS.includes(e.target.id) || e.target.dataset?.layer) save(); }); // « auto » : réduction automatique du budget, non mémorisée
  $('settings-reset').onclick = () => { localStorage.removeItem(KEY); location.reload(); };
}
