// Réglages : unités, accessibilité, cache hors ligne et statistiques d'usage locales.
import { $, setSafePalette, isSafePalette } from './util.js';
import { prefs, loadUnits, setUnits } from './units.js';
import { getUsage, resetUsage, topTile, fmtDuration } from './usage.js';
import { refreshScaleBar } from './scalebar.js';
import { state, hooks } from './state.js';
import { applyTheme } from './panel.js';
import { renderStatus } from './status.js';
import { NODE_CACHE } from './copcio.js'; // « copc-v3 » : nœuds de dalles gardés par worker.js
import { clearMyData } from './mydata.js';
import { tr } from './i18n.js';
import { SERVICES } from './services.js';
import { initOffline, renderOfflineView } from './offline.js';

const A11Y = 'a11y';
export function applyA11y(o) {
  const c = document.documentElement.classList;
  c.toggle('a11y-big', !!o.big); c.toggle('a11y-contrast', !!o.contrast); c.toggle('a11y-calm', !!o.calm);
}
const readA11y = () => { try { return JSON.parse(localStorage.getItem(A11Y) || '{}'); } catch { return {}; } };

async function offlineSummary() {
  if (!('caches' in window)) return 'Le cache hors ligne n\'est pas disponible dans ce navigateur.';
  try {
    const n = async (name) => (await (await caches.open(name)).keys()).length;
    const [app, libs, data, maps] = await Promise.all([n('app-v1'), n('libs-v1'), n(NODE_CACHE), n('maps-v1')]);
    const ctl = navigator.serviceWorker?.controller ? 'actif' : 'pas encore actif (recharge la page)';
    return `Cache ${ctl} : ${app} fichiers de l'application, ${libs} bibliothèques, ${data} morceaux de dalles, ${maps} tuiles de fonds de carte.`;
  } catch { return 'Cache indisponible.'; }
}

function renderUsage() {
  const u = getUsage(), top = topTile(u);
  $('usage-info').textContent = `Depuis le ${u.since} : ${u.opened} dalle(s) ouverte(s), ${fmtDuration(u.seconds)} en vue 3D, ${u.sessions} visite(s)` + (top ? ` · la plus ouverte : ${top[0]} (${top[1]} fois)` : '') + '.';
}

export function initPrefs() {
  loadUnits();
  const dlg = $('prefs');
  $('pref-theme').value = document.documentElement.dataset.theme;
  $('pref-theme').onchange = () => applyTheme($('pref-theme').value);
  let dock = 'md'; try { dock = localStorage.getItem('dock-size') || 'md'; } catch { /* ignore */ }
  const setDock = (d) => { for (const c of ['sm', 'lg']) document.documentElement.classList.toggle('dock-' + c, d === c); };
  $('pref-dock').value = dock; setDock(dock);
  $('pref-dock').onchange = () => { const d = $('pref-dock').value; setDock(d); try { localStorage.setItem('dock-size', d); } catch { /* ignore */ } };
  $('pref-keys').onclick = () => { dlg.close(); $('keys').showModal(); };
  $('pref-length').value = prefs.length; $('pref-slope').value = prefs.slope;
  const onUnits = () => { setUnits({ length: $('pref-length').value, slope: $('pref-slope').value }); refreshScaleBar(); hooks.viewChanged(); };
  $('pref-length').onchange = onUnits; $('pref-slope').onchange = onUnits;
  let cvd = 'off'; try { cvd = localStorage.getItem('cvd') || 'off'; } catch { /* ignore */ }
  const setCvd = (v) => { setSafePalette(v === 'safe'); $('pref-cvd').value = v; try { localStorage.setItem('cvd', v); } catch { /* ignore */ } hooks.classesChanged?.(); if (state.store) hooks.refresh(); };
  hooks.sigParts.push(() => (isSafePalette() ? 1 : 0)); setCvd(cvd);
  $('pref-cvd').onchange = () => setCvd($('pref-cvd').value);
  const a = readA11y();
  $('pref-big').checked = !!a.big; $('pref-contrast').checked = !!a.contrast; $('pref-calm').checked = !!a.calm;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches && a.calm === undefined) { $('pref-calm').checked = true; }
  if (window.matchMedia?.('(prefers-contrast: more)').matches && a.contrast === undefined) { $('pref-contrast').checked = true; } // préférence du système, tant que l'utilisateur n'a pas choisi
  const onA11y = () => {
    const o = { big: $('pref-big').checked, contrast: $('pref-contrast').checked, calm: $('pref-calm').checked };
    applyA11y(o); try { localStorage.setItem(A11Y, JSON.stringify(o)); } catch { /* ignore */ }
  };
  for (const id of ['pref-big', 'pref-contrast', 'pref-calm']) $(id).onchange = onA11y;
  applyA11y({ big: $('pref-big').checked, contrast: $('pref-contrast').checked, calm: $('pref-calm').checked });
  $('pref-clear-cache').onclick = async () => {
    for (const k of ['app-v1', 'libs-v1', 'copc-v1', 'copc-v2', NODE_CACHE, 'maps-v1']) await caches.delete(k).catch(() => {});
    $('offline-info').textContent = await offlineSummary();
  };
  $('pref-clear-usage').onclick = () => { resetUsage(); renderUsage(); };
  $('pref-clear-all').onclick = async () => {
    if (!confirm(tr('Effacer définitivement les lieux, scènes, réglages, statistiques et caches enregistrés dans ce navigateur ? Cette action est irréversible.'))) return;
    const r = await clearMyData();
    $('pref-clear-all-info').textContent = `${tr('Données effacées')} (${r.keys} ${tr('entrées')}, ${r.caches} ${tr('caches')}). ${tr('Rechargement…')}`;
    setTimeout(() => location.reload(), 900);
  };
  // La liste des services est reconstruite à chaque ouverture : la langue est alors définitive
  const fillServices = () => { const svc = $('services-table'); svc.replaceChildren(); for (const s of SERVICES) { const a = svc.insertRow().insertCell(); const n = document.createElement('b'); n.textContent = tr(s.role); const h = document.createElement('small'); h.className = 'svc-host'; h.textContent = s.hosts; const d = document.createElement('small'); d.textContent = `${tr('Reçoit')} : ${tr(s.sent)}`; a.append(n, h, d); } };
  $('btn-prefs').onclick = async () => { fillServices(); renderUsage(); renderStatus($('status-table')); renderOfflineView(); $('offline-info').textContent = await offlineSummary(); dlg.showModal(); };
  $('prefs-close').onclick = () => dlg.close();
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  // pastille « hors ligne »
  initOffline(); initSkipLink();
}

// Lien d'évitement : place le focus sur la vue 3D si elle est affichée, sinon sur la carte
export function initSkipLink() {
  const a = document.getElementById('skip-link');
  if (!a) return;
  a.addEventListener('click', (e) => {
    e.preventDefault();
    const v = document.getElementById('viewer'), t = v && !v.hidden ? v : document.querySelector('#map canvas');
    t?.focus();
  });
}

export function registerOffline() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    const first = !navigator.serviceWorker.controller; // première visite : la page s'est chargée sans passer par le service worker
    navigator.serviceWorker.register('./sw.js').then(async () => {
      if (!first) return;
      // on lui confie la liste des fichiers déjà chargés, pour que l'application se rouvre hors ligne sans attendre une deuxième visite
      const reg = await navigator.serviceWorker.ready, own = location.origin + '/';
      reg.active?.postMessage({ type: 'precache', urls: ['./', 'manifest.webmanifest', 'worker.js', ...performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(own) ? !/\.copc\.laz/i.test(u) : /^https:\/\/(esm\.sh|unpkg\.com)\//.test(u))] });
    }).catch(() => { /* sans service worker, l'application fonctionne comme avant */ });
  }
}
