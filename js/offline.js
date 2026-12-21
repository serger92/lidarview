// Hors ligne : combien de tuiles de la vue sont déjà en cache, préchargement de la zone visible, et indicateur de connexion lente.
import { $ } from './util.js';
import { map } from './map.js';
import { planPrefetch, MAX_PREFETCH } from './offlinecore.js';
import { tr, getLang } from './i18n.js';

const colon = () => (getLang() === 'fr' ? ' : ' : ': ');

export const MAPS_CACHE = 'maps-v1', MAX_MAPS = 3000; // même cache que sw.js

// Couches raster actuellement visibles de la carte, avec leur modèle d'adresse
export function activeLayers() {
  const st = map.getStyle(), out = [];
  for (const l of st.layers) {
    if (l.type !== 'raster' || (l.layout?.visibility ?? 'visible') !== 'visible') continue;
    const s = st.sources[l.source];
    if (s?.tiles?.[0]) out.push({ url: s.tiles[0], maxzoom: s.maxzoom });
  }
  return out;
}
export function viewPlan(extra = 0) {
  const b = map.getBounds();
  return planPrefetch({ bounds: { w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() }, zoom: map.getZoom(), layers: activeLayers(), extra });
}

// { cached, total } pour la vue actuelle (niveau de zoom courant)
export async function viewCoverage() {
  if (!('caches' in window)) return { cached: 0, total: 0, supported: false };
  const { urls } = viewPlan(0), cache = await caches.open(MAPS_CACHE);
  let cached = 0;
  await Promise.all(urls.map(async (u) => { if (await cache.match(u)) cached++; }));
  return { cached, total: urls.length, supported: true };
}

// Précharge la zone visible et deux niveaux de zoom plus détaillés. onProgress(fait, total) ; signal : AbortController.signal
export async function prefetchView(onProgress, signal) {
  const plan = viewPlan(2), cache = await caches.open(MAPS_CACHE), todo = [];
  for (const u of plan.urls) if (!(await cache.match(u))) todo.push(u);
  let done = plan.urls.length - todo.length, failed = 0, i = 0;
  onProgress?.(done, plan.urls.length);
  const worker = async () => {
    while (i < todo.length && !signal?.aborted) {
      const u = todo[i++];
      try {
        const r = await fetch(u, { mode: 'cors', credentials: 'omit', signal });
        if (r.ok && r.status === 200 && /^image\//i.test(r.headers.get('content-type') || '')) await cache.put(u, r); else failed++;
      } catch { failed++; }
      onProgress?.(++done, plan.urls.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const keys = await cache.keys(); for (let k = 0; k < keys.length - MAX_MAPS; k++) await cache.delete(keys[k]);
  return { total: plan.urls.length, failed, aborted: !!signal?.aborted, skipped: plan.skipped, truncated: plan.truncated, zooms: plan.zooms };
}

// Connexion lente ou économie de données demandée par l'utilisateur
export const slowConnection = (c = navigator.connection) => !!c && (!!c.saveData || /(^|-)(2g|3g)$/.test(c.effectiveType || ''));

let ctrl = null;
export async function renderOfflineView() {
  const el = $('offline-view');
  if (!el) return;
  const c = await viewCoverage();
  el.textContent = !c.supported ? tr('Le cache hors ligne n\'est pas disponible dans ce navigateur.') : c.total ? `${tr('Cette vue')}${colon()}${c.cached} / ${c.total} ${tr('tuiles du fond de carte déjà en cache')}.` : tr('Aucune tuile de la Géoplateforme dans cette vue (fond sans préchargement).');
}

export function initOffline() {
  const btn = $('pref-prefetch'), bar = $('prefetch-progress'), info = $('prefetch-info');
  btn.onclick = async () => {
    if (ctrl) { ctrl.abort(); return; }
    ctrl = new AbortController(); btn.textContent = tr('Annuler le préchargement'); bar.hidden = false; bar.value = 0; info.textContent = '';
    try {
      const r = await prefetchView((d, t) => { bar.max = t || 1; bar.value = d; }, ctrl.signal);
      info.textContent = `${r.aborted ? tr('Préchargement annulé') : tr('Préchargement terminé')}${colon()}${r.total} ${tr('tuiles')}${r.failed ? `, ${r.failed} ${tr('échecs')}` : ''}${r.truncated ? ` (${tr('limité à')} ${MAX_PREFETCH})` : ''}.${r.skipped ? ' ' + tr('Les fonds d\'autres serveurs ne sont pas préchargés : ceux que tu regardes sont gardés au passage.') : ''}`;
    } catch { info.textContent = tr('Préchargement impossible.'); }
    ctrl = null; btn.textContent = tr('Précharger la zone visible'); bar.hidden = true;
    renderOfflineView();
  };
  const net = () => { $('offline-badge').hidden = navigator.onLine; $('slow-badge').hidden = !navigator.onLine || !slowConnection(); };
  addEventListener('online', net); addEventListener('offline', net); navigator.connection?.addEventListener?.('change', net); net();
}
