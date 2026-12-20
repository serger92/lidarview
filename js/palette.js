// Palette de commandes (Ctrl/Cmd + K) : tape quelques lettres, Entrée lance la fonction. Les commandes sont lues dans l'interface (rail, dock, préréglages), donc toujours à jour.
import { $ } from './util.js';
import { tr } from './i18n.js';
import { PRESETS, applyPreset } from './presets.js';

import { score, rank } from './fuzzy.js';
export { score, rank };

function commands() {
  const out = [], btn = (b, group) => { const t = (b.title || b.getAttribute('aria-label') || '').split(/[:(]/)[0].trim(); if (t && !b.hidden) out.push({ label: tr(t), group, run: () => b.click() }); };
  if (!$('viewer').hidden) for (const b of document.querySelectorAll('#rail .rail-btn')) btn(b, 'Section');
  for (const b of document.querySelectorAll('#dock .btn')) btn(b, 'Outil');
  if (!$('viewer').hidden) for (const [id, p] of Object.entries(PRESETS)) out.push({ label: `${tr('Préréglage')} : ${tr(p.label)}`, group: 'Rendu', run: () => applyPreset(id) });
  out.push({ label: tr('Changer de thème'), group: 'Outil', run: () => $('btn-theme')?.click() });
  return out;
}

export function initPalette() {
  const box = $('palette'), input = $('palette-in'), list = $('palette-list');
  let items = [], sel = 0;
  const draw = () => {
    list.replaceChildren(...items.map((c, i) => { const li = document.createElement('li'); li.className = i === sel ? 'on' : ''; li.textContent = c.label; const g = document.createElement('small'); g.textContent = tr(c.group); li.append(g); li.onmousedown = (e) => { e.preventDefault(); run(i); }; return li; }));
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  const refresh = () => { items = rank(input.value, commands()); sel = 0; draw(); };
  const close = () => { box.hidden = true; };
  const run = (i) => { const c = items[i]; close(); if (c) setTimeout(c.run, 30); };
  const open = () => { box.hidden = false; input.value = ''; refresh(); input.focus(); };
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); box.hidden ? open() : close(); }
  });
  input.addEventListener('input', refresh);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') { run(sel); e.preventDefault(); }
    else if (e.key === 'Escape') { close(); e.stopPropagation(); }
  });
  box.addEventListener('mousedown', (e) => { if (e.target === box) close(); });
}
