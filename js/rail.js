// Rail d'icônes à gauche de la vue 3D : une icône par section du panneau, qui s'ouvre comme un tiroir. Re-cliquer l'icône active referme le tiroir.
import { $ } from './util.js';
import { MODE_KEY, sectionKey, initialMode, sectionShown } from './uimode.js';

const KEY = 'rail-sec';
const P = {
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h6a4 4 0 0 0 0-8h-4a4 4 0 0 1 0-8h6"/>',
  ruler: '<rect x="2" y="8" width="20" height="8" rx="1" transform="rotate(-30 12 12)"/><path d="M8 12l1.5 2.5M12 10l1.5 2.5M16 8l1.5 2.5"/>',
  building: '<path d="M4 21V4h10v17M14 9h6v12M8 8h2M8 12h2M8 16h2M3 21h18"/>',
  waves: '<path d="M2 8c3 0 3 2 5 2s2-2 5-2 3 2 5 2 2-2 5-2M2 15c3 0 3 2 5 2s2-2 5-2 3 2 5 2 2-2 5-2"/>',
  bars: '<path d="M5 21V11M12 21V4M19 21v-7"/>',
  grid: '<rect x="3" y="3" width="8" height="8"/><rect x="13" y="3" width="8" height="8"/><rect x="3" y="13" width="8" height="8"/><rect x="13" y="13" width="8" height="8"/>',
  mountain: '<path d="M2 20l7-12 4 6 3-4 6 10z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  updown: '<path d="M12 3v18M7 8l5-5 5 5M7 16l5 5 5-5"/>',
  cube: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M10 8l6 4-6 4z"/>',
  plane: '<path d="M2 12l20-8-8 20-3-9z"/>',
  slice: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 12h18" stroke-dasharray="3 2"/>',
  list: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  foot: '<path d="M8 3c-2 0-3 3-3 6s1 4 3 4 3-1 3-4-1-6-3-6zM16 11c-2 0-3 3-3 6s1 4 3 4 3-1 3-4-1-6-3-6z"/>',
  lasso: '<path d="M12 4c-5 0-9 2-9 5s4 5 9 5 9-2 9-5-4-5-9-5z"/><path d="M8 14c0 3 1 5 3 6"/>',
  peak: '<path d="M2 21l8-14 4 7 3-4 5 11z"/><path d="M10 7V2l4 1.5-4 1.5"/>',
  cloud: '<path d="M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1 0 9z"/>',
  trail: '<path d="M3 19c4 0 3-6 7-6s3 6 7 6 2-10 4-14"/><circle cx="3" cy="19" r="1.5"/><circle cx="21" cy="5" r="1.5"/>',
  scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M4 14l4-4 3 3 4-5 5 6"/>',
  land: '<path d="M3 18l5-7 4 5 3-4 6 6z"/><path d="M4 8h4M14 6h6M16 9h4"/>',
  roof: '<path d="M3 12l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M9 20v-6h6v6"/>',
  tree: '<path d="M12 22v-5"/><path d="M12 17c-4 0-6-3-5-6-1-3 1-7 5-9 4 2 6 6 5 9 1 3-1 6-5 6z"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  db: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  dot: '<circle cx="12" cy="12" r="3"/>',
  label: '<path d="M4 7V5h16v2M12 5v14M9 19h6"/>',
  box: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  pool: '<path d="M8 3v11M16 3v11M8 6.5h8M8 10.5h8"/><path d="M3 17c2 0 2 1.6 4.5 1.6S10 17 12 17s2.5 1.6 4.5 1.6S19 17 21 17M3 21c2 0 2 1 4.5 1S10 21 12 21s2.5 1 4.5 1S19 21 21 21"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  more: '<path d="M12 5v14M5 12h14"/>',
  less: '<path d="M5 12h14"/>',
  dig: '<path d="M3 20h18"/><path d="M5 20l3-7h8l3 7"/><path d="M12 4v6M9 7l3 3 3-3"/>',
};
const BY_ID = { adv3d: 'sliders', opendata: 'db', toponyms: 'label', pools: 'pool', massing: 'box', earthwork: 'dig', trail: 'trail', trees: 'tree', roofs: 'roof', terrainx: 'scan', landscape: 'land', walk: 'foot', lasso: 'lasso', peaks: 'peak', weather: 'cloud', osm: 'route', measure: 'ruler', analyses: 'building', reliefwater: 'waves', 'stats-card': 'bars', 'tiles-card': 'grid', terrain: 'mountain', sun: 'sun', altitude: 'updown', scenes3d: 'cube', tour: 'play', flight: 'plane', cut: 'slice' };
export const iconFor = (id, index, last) => P[BY_ID[id] || (index === 0 ? 'eye' : last ? 'list' : 'dot')];

const titleOf = (d) => { const s = d.querySelector(':scope > summary').cloneNode(true); s.querySelectorAll('small, .sec-help').forEach((x) => x.remove()); return s.textContent.trim(); };

const svg = (inner) => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
let mode = 'expert', applyMode = () => {}, openByKey = () => {};
export const getMode = () => mode;
export function setMode(m) {
  mode = m === 'simple' ? 'simple' : 'expert';
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* ignore */ }
  applyMode();
}
export const openSection = (key) => openByKey(key); // ouvre une section, même absente du mode simple

export function initRail() {
  const panel = $('panel'), secs = [...panel.querySelectorAll(':scope > details')];
  if (!panel || !secs.length) return;
  const rail = document.createElement('nav');
  rail.id = 'rail'; rail.className = 'glass'; rail.setAttribute('aria-label', 'Sections'); rail.hidden = panel.hidden;
  panel.before(rail);
  let cur = 0, saved = null, known = false;
  try { saved = localStorage.getItem(MODE_KEY); known = localStorage.getItem(KEY) !== null; } catch { /* ignore */ }
  mode = initialMode(saved, known);
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* ignore */ } // figé dès la première visite
  const keys = secs.map((d, i) => sectionKey(d.id, i, i === secs.length - 1));
  const tool = (id, inner, click) => { const b = document.createElement('button'); b.type = 'button'; b.id = id; b.className = 'rail-tool'; b.innerHTML = svg(inner); b.onclick = click; rail.append(b); return b; };
  const find = tool('rail-find', P.search, () => document.dispatchEvent(new Event('open-palette')));
  find.title = 'Chercher un outil (Ctrl + K)'; find.setAttribute('aria-label', 'Chercher un outil');
  try { cur = Math.min(secs.length - 1, Math.max(0, +localStorage.getItem(KEY) || 0)); } catch { /* ignore */ }
  const btns = secs.map((d, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'rail-btn';
    b.innerHTML = svg(iconFor(d.id, i, i === secs.length - 1));
    const label = () => { const t = titleOf(d); b.title = t; b.setAttribute('aria-label', t); };
    label(); b.onmouseenter = label; b.onfocus = label;
    b.onclick = () => {
      const closed = document.body.classList.contains('panel-hidden');
      if (i === cur && !closed) { document.body.classList.add('panel-hidden'); return; }
      document.body.classList.remove('panel-hidden'); show(i);
    };
    new MutationObserver(() => sync()).observe(d, { attributes: true, attributeFilter: ['hidden'] });
    rail.append(b);
    return b;
  });
  const sw = tool('rail-mode', '', () => setMode(mode === 'simple' ? 'expert' : 'simple'));
  function sync() {
    btns.forEach((b, i) => { b.hidden = secs[i].hidden || !sectionShown(mode, keys[i], i === cur); });
  }
  applyMode = () => {
    const simple = mode === 'simple', t = simple ? 'Afficher toutes les sections (mode expert)' : 'Mode simple : seulement les sections essentielles';
    sw.innerHTML = svg(simple ? P.more : P.less); sw.title = t; sw.setAttribute('aria-label', t);
    if (simple && !sectionShown(mode, keys[cur], false)) show(0); else sync();
    if ($('pref-mode')) $('pref-mode').value = mode;
  };
  openByKey = (key) => { const i = keys.indexOf(key); if (i < 0 || secs[i].hidden) return null; document.body.classList.remove('panel-hidden'); show(i); btns[i].focus({ preventScroll: true }); btns[i].scrollIntoView({ block: 'nearest' }); return secs[i]; };
  function show(i) {
    cur = i; try { localStorage.setItem(KEY, String(i)); } catch { /* ignore */ }
    secs.forEach((d, k) => { d.classList.toggle('cur', k === i); if (k === i) d.open = true; });
    btns.forEach((b, k) => { b.classList.toggle('active', k === i); b.setAttribute('aria-pressed', String(k === i)); });
    panel.scrollTop = 0; sync();
  }
  panel.classList.add('railmode');
  show(cur); applyMode();
  if ($('pref-mode')) $('pref-mode').onchange = () => setMode($('pref-mode').value);
  new MutationObserver(() => { rail.hidden = panel.hidden; }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
}
