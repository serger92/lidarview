// Info-bulles du rail et du dock : un libellé court à côté du bouton, avec le raccourci clavier.
import { keyLabel } from './shortcuts.js';

// « Google Maps : clique… » → « Google Maps » ; retire aussi les précisions entre parenthèses
export const shortLabel = (t) => String(t || '').split(' : ')[0].replace(/\s*\([^)]*\)/g, '').trim();

export function initTooltips() {
  const tip = document.createElement('div');
  tip.id = 'tip'; tip.className = 'glass'; tip.hidden = true; tip.setAttribute('role', 'tooltip');
  document.body.append(tip);
  let cur = null;
  const hide = () => { tip.hidden = true; if (cur) { if (cur._title) cur.setAttribute('title', cur._title); cur = null; } };
  const show = (b) => {
    if (cur === b) return;
    hide();
    const title = b.getAttribute('title') || b.getAttribute('aria-label');
    if (!title) return;
    cur = b; cur._title = b.getAttribute('title');
    if (cur._title) b.removeAttribute('title'); // pas de double info-bulle
    tip.replaceChildren(document.createTextNode(shortLabel(title)));
    let key = b.dataset.key;
    if (!key && b.closest('#rail')) { const i = [...document.querySelectorAll('#rail .rail-btn:not([hidden])')].indexOf(b); if (i >= 0 && i < 10) key = keyLabel(i); }
    if (key) { const k = document.createElement('kbd'); k.textContent = key; tip.append(k); }
    tip.hidden = false;
    const r = b.getBoundingClientRect(), t = tip.getBoundingClientRect();
    if (b.closest('#rail')) { tip.style.left = r.right + 10 + 'px'; tip.style.top = r.top + (r.height - t.height) / 2 + 'px'; }
    else { tip.style.left = Math.max(6, Math.min(innerWidth - t.width - 6, r.left + (r.width - t.width) / 2)) + 'px'; tip.style.top = r.top - t.height - 10 + 'px'; }
  };
  const within = (e) => e.target.closest?.('#rail .rail-btn, #dock .btn');
  document.addEventListener('mouseover', (e) => { const b = within(e); if (b) show(b); });
  document.addEventListener('mouseout', (e) => { if (within(e)) hide(); });
  document.addEventListener('focusin', (e) => { const b = within(e); if (b && b.matches(':focus-visible')) show(b); });
  document.addEventListener('focusout', (e) => { if (within(e)) hide(); });
  document.addEventListener('click', hide);
}
