// Raccourcis clavier : chiffres pour les sections du rail, lettres pour les boutons du dock. S'ajoute aux touches de navigation 3D (flèches, + -, T, H, N, C, ?).
import { $ } from './util.js';

// Touche (en minuscule) → identifiant du bouton du dock
export const KEYMAP = { s: 'btn-shot', p: 'btn-present', i: 'btn-tilecard', g: 'btn-gmaps', b: 'btn-compass' };
// Chiffre → numéro de section du rail (1…9 puis 0 pour la dixième), ou -1
export const railIndex = (key) => (/^[1-9]$/.test(key) ? +key - 1 : key === '0' ? 9 : -1);
export const keyLabel = (i) => (i === 9 ? '0' : String(i + 1));

export function initShortcuts() {
  for (const [k, id] of Object.entries(KEYMAP)) { const b = $(id); if (b) b.dataset.key = k.toUpperCase(); }
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (e.target.matches?.('input, select, textarea, [contenteditable]')) return;
    if (document.querySelector('dialog[open]')) { if (e.key === 'k' || e.key === 'K') $('keys').close(); return; }
    const k = e.key.toLowerCase();
    if (k === 'k') { $('keys').showModal(); e.preventDefault(); return; }
    if (!$('viewer').hidden) {
      const i = railIndex(e.key);
      if (i >= 0) { const b = [...document.querySelectorAll('#rail .rail-btn:not([hidden])')][i]; if (b) { b.click(); e.preventDefault(); } return; }
    }
    const id = KEYMAP[k], b = id && $(id);
    if (b && !b.hidden && !document.body.classList.contains('present')) { b.click(); e.preventDefault(); }
  });
  $('keys-close').onclick = () => $('keys').close();
  $('keys').addEventListener('click', (e) => { if (e.target === $('keys')) $('keys').close(); });
}
