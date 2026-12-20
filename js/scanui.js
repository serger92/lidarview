// Bouton et raccourci du balayage LiDAR ; lancé automatiquement une fois quand une dalle est complète.
import { $ } from './util.js';
import { hooks, state } from './state.js';
import { startScan, stopScan, scanDone, markScanDone, resetScan, scan } from './scan.js';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const run = () => startScan(() => hooks.refresh());
export const resetScanUi = () => resetScan();

export function initScanUi() {
  $('btn-scan').onclick = () => (scan.on ? stopScan() : run());
  const settle = hooks.onSettle;
  hooks.onSettle = (first) => {
    settle(first);
    if (!scanDone() && !reduced() && document.getElementById('splash') === null && (state.shown?.m || 0) > 400000) { markScanDone(); setTimeout(run, 400); }
  };
  addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'l' && !e.ctrlKey && !e.metaKey && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && !$('viewer').hidden) scan.on ? stopScan() : run(); });
}
