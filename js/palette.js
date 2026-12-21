// Palette de commandes (Ctrl/Cmd + K) : tape quelques lettres, Entrée lance la fonction. Les commandes sont lues dans l'interface (sections et leurs réglages, dock, préréglages), donc toujours à jour.
import { $, status } from './util.js';
import { openSection } from './rail.js';
import { sectionKey } from './uimode.js';
import { SYNONYMS, sectionTitle, sectionControls } from './toolindex.js';
import { tr } from './i18n.js';
import { PRESETS, applyPreset } from './presets.js';

import { score, rank } from './fuzzy.js';
export { score, rank };

// Va à un réglage : ouvre sa section, déplie ses parents, le met en évidence et lui donne le focus (sans l'activer)
function reveal(key, el) {
  const d = openSection(key); if (!d || !el) return;
  for (let p = el.parentElement; p && p !== d; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
  let t = el; while (t !== d && !t.getClientRects().length) t = t.parentElement; // réglage masqué pour l'instant : on montre le bloc qui le contient
  if (t === d) return;
  t.scrollIntoView({ block: 'center' }); t.classList.add('tool-found'); setTimeout(() => t.classList.remove('tool-found'), 2600);
  if (t === el) (el.matches('button') ? el : el.querySelector('input, select'))?.focus({ preventScroll: true });
}

function commands(query) {
  const out = [], in3d = !$('viewer').hidden, btn = (b, group) => { const t = (b.title || b.getAttribute('aria-label') || '').split(/[:(]/)[0].trim(); if (t && !b.hidden) out.push({ label: tr(t), group, run: () => b.click() }); };
  const secs = [...document.querySelectorAll('#panel > details')];
  secs.forEach((d, i) => {
    if (d.hidden) return;
    const key = sectionKey(d.id, i, i === secs.length - 1), title = sectionTitle(d), need = () => status(tr('Ouvre d\'abord une dalle LiDAR : cet outil travaille sur la vue 3D.'));
    out.push({ label: title, group: in3d ? 'Section' : 'Vue 3D', keys: SYNONYMS[key], boost: 5, run: in3d ? () => openSection(key) : need });
    if (query.trim()) for (const c of sectionControls(d)) out.push({ label: c.label, where: title, keys: c.keys, run: in3d ? () => reveal(key, c.el) : need });
  });
  for (const b of document.querySelectorAll('#dock .btn')) btn(b, 'Outil');
  if (in3d) for (const [id, p] of Object.entries(PRESETS)) out.push({ label: `${tr('Préréglage')} : ${tr(p.label)}`, group: 'Rendu', run: () => applyPreset(id) });
  out.push({ label: tr('Changer de thème'), group: 'Outil', run: () => $('btn-theme')?.click() });
  return out;
}

export function initPalette() {
  const box = $('palette'), input = $('palette-in'), list = $('palette-list');
  let items = [], sel = 0;
  const draw = () => {
    list.replaceChildren(...items.map((c, i) => {
      const li = document.createElement('li'); li.id = 'palette-o' + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(i === sel)); li.className = i === sel ? 'on' : ''; li.textContent = c.label;
      const g = document.createElement('small'); g.textContent = c.where || tr(c.group); li.append(g); li.onmousedown = (e) => { e.preventDefault(); run(i); }; return li;
    }));
    if (!items.length) { const li = document.createElement('li'); li.className = 'none'; li.textContent = tr('Aucun outil trouvé'); list.append(li); }
    if (items.length) input.setAttribute('aria-activedescendant', 'palette-o' + sel); else input.removeAttribute('aria-activedescendant');
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  const refresh = () => { items = rank(input.value, commands(input.value), input.value.trim() ? 14 : 60); sel = 0; draw(); };
  const close = () => { box.hidden = true; };
  const run = (i) => { const c = items[i]; close(); if (c) setTimeout(c.run, 30); };
  const open = () => { box.hidden = false; input.value = ''; refresh(); input.focus(); };
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); box.hidden ? open() : close(); }
  });
  document.addEventListener('open-palette', open);
  input.addEventListener('input', refresh);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.max(0, Math.min(items.length - 1, sel + 1)); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') { run(sel); e.preventDefault(); }
    else if (e.key === 'Escape') { close(); e.stopPropagation(); }
  });
  box.addEventListener('mousedown', (e) => { if (e.target === box) close(); });
}
