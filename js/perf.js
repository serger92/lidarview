// Fluidité sur petit écran : mesure les images par seconde pendant les gestes, choisit un budget de points adapté à l'appareil
// et le réduit tout seul (jamais il ne l'augmente) quand la vue 3D rame ou que la mémoire de la page se remplit.
import { $ } from './util.js';
import { hooks } from './state.js';
import { frames } from './edl.js';
import { tr, getLang } from './i18n.js';
import { START, stepDown, createGovernor, memoryPressure, perf, deviceClassNow } from './perfcore.js';

const KEY = 'perf-auto';

// Message qui reste affiché quelques secondes (la ligne d'état est réécrite à chaque chargement)
let noticeTimer = 0;
function notice(text) {
  $('notice-t').textContent = text; $('notice').hidden = false;
  clearTimeout(noticeTimer); noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 12000);
}

export function lower(why) {
  const sel = $('budget'), next = stepDown(+sel.value);
  if (next == null) return false;
  sel.value = String(next);
  sel.dispatchEvent(new CustomEvent('change', { bubbles: true, detail: { auto: true } })); // « auto » : réglage temporaire, non mémorisé comme un choix de l'utilisateur
  perf.reductions++; perf.samples = [];
  notice(`${tr(why)} : ${tr('budget réduit à')} ${(next / 1e6).toLocaleString(getLang() === 'fr' ? 'fr-FR' : 'en-GB')} M ${tr('points')}. ${tr('Réglable dans « Budget points » ou dans les réglages.')}`);
  return true;
}

export function initPerf() {
  try { perf.auto = localStorage.getItem(KEY) !== '0'; } catch { /* stockage indisponible */ }
  $('notice-x').onclick = () => { $('notice').hidden = true; };
  const box = $('pref-perf-auto');
  box.checked = perf.auto;
  box.onchange = () => { perf.auto = box.checked; try { localStorage.setItem(KEY, perf.auto ? '1' : '0'); } catch { /* ignore */ } };
  const cls = deviceClassNow(), start = START[cls];
  let saved = {}; try { saved = JSON.parse(localStorage.getItem('lidarhd.settings') || '{}'); } catch { /* ignore */ }
  if (start && !('budget' in saved)) { $('budget').value = String(start); }
  const gov = createGovernor();
  let moved = false, lastN = frames.n, lastT = performance.now();
  hooks.viewListeners.push(() => { moved = true; });
  setInterval(() => {
    const now = performance.now(), n = frames.n, fps = ((n - lastN) * 1000) / Math.max(1, now - lastT);
    lastN = n; lastT = now;
    if (moved && fps > 0) { // une mesure ne compte que si la caméra a bougé pendant la seconde
      perf.samples.push(Math.round(fps * 10) / 10); if (perf.samples.length > 12) perf.samples.shift();
      if (gov.push(fps) && perf.auto) lower('Vue 3D lente');
    } else gov.reset();
    moved = false;
    const m = performance.memory;
    if (perf.auto && m && memoryPressure(m.usedJSHeapSize, m.jsHeapSizeLimit)) lower('Mémoire presque pleine');
  }, 1000);
}
