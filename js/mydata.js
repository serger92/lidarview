// « Effacer mes données » : supprime tout ce que l'application garde dans ce navigateur (lieux, scènes, dernière scène, historique,
// réglages, usage, caches hors ligne, base des dalles). Le domaine github.io est partagé avec d'autres sites : on ne supprime que les clés
// qui appartiennent à LidarView, jamais le reste du stockage.
export const APP_KEYS = ['lidarhd.places', 'lidarhd.scenes', 'lidarhd.last', 'lidarhd.settings', 'lidarhd.zoneref', 'recent-tiles', 'usage', 'roofSim', 'adv3d', 'units', 'a11y', 'cvd', 'dock-size', 'lang', 'theme', 'night', 'panel-w', 'rail-sec', 'ui-mode', 'perf-auto', 'compass-hidden', 'loadpop-off', 'welcome-off'];
export const APP_CACHES = ['app-v1', 'libs-v1', 'maps-v1', 'copc-v1', 'copc-v2', 'copc-v3'];
export const isAppKey = (k) => APP_KEYS.includes(k) || /^lidarhd\./.test(k);

// Pure : retire les clés de l'application d'un stockage de type localStorage ; renvoie le nombre de clés supprimées
export function clearKeys(storage) {
  const mine = []; for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k != null && isAppKey(k)) mine.push(k); }
  for (const k of mine) storage.removeItem(k);
  return mine.length;
}

// Tout effacer : stockage local, caches et base IndexedDB. Renvoie { keys, caches }
export async function clearMyData({ storage = globalThis.localStorage, cacheStorage = globalThis.caches, idb = globalThis.indexedDB } = {}) {
  let keys = 0, caches = 0;
  try { keys = clearKeys(storage); } catch { /* stockage indisponible */ }
  if (cacheStorage) for (const k of APP_CACHES) { try { if (await cacheStorage.delete(k)) caches++; } catch { /* ignore */ } }
  if (idb) await new Promise((res) => { try { const r = idb.deleteDatabase('lidarhd'); r.onsuccess = r.onerror = r.onblocked = () => res(); } catch { res(); } });
  return { keys, caches };
}
