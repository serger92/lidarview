// Service worker : l'application, ses bibliothèques et les fonds de carte déjà vus s'ouvrent sans réseau (les morceaux de dalles déjà lus sont gardés par worker.js).
// - fichiers de l'application : réseau d'abord (toujours à jour), cache en secours
// - page de démarrage : réseau d'abord, rangée sans sa chaîne de requête pour se rouvrir hors ligne quelle que soit l'adresse (« ./ », index.html, ?source=pwa…)
// - bibliothèques : hébergées dans vendor/ (même origine), donc traitées comme les fichiers de l'application ; la branche « isLib » (esm.sh, unpkg.com) ne sert plus qu'aux anciennes installations
// - dalles .copc.laz : jamais interceptées. worker.js range lui-même chaque nœud lu dans le cache « copc-v3 » (clé par nœud, indépendante
//   du découpage des requêtes) et garde l'ouverture des dalles dans IndexedDB ; une plage rangée ici ne resservirait presque jamais.
const APP = 'app-v1', LIBS = 'libs-v1', MAPS = 'maps-v1', MAX_MAPS = 3000;

// Range une réponse complète ; jamais un 206 (refusé par Cache) ni une réponse opaque. Une erreur d'écriture (quota) reste sans effet.
const storable = (r) => r.status === 200 && r.type !== 'opaque';
const keep = (cache, key, r) => { try { return cache.put(key, r.clone()).catch(() => {}); } catch { return Promise.resolve(); } };
// Clé d'une page : sans chaîne de requête ni ancre, et « index.html » ramené à son dossier
const pageKey = (href) => { const u = new URL(href); u.search = ''; u.hash = ''; u.pathname = u.pathname.replace(/\/index\.html$/i, '/'); return u.href; };
const isLib = (u) => u.protocol === 'https:' && (u.hostname === 'esm.sh' || u.hostname === 'unpkg.com');
const isPage = (req, url) => req.mode === 'navigate' || /\/(index\.html)?$/i.test(url.pathname);

// Première visite : la page a été chargée avant que le service worker ne la contrôle. On range donc la page de démarrage dès l'installation, et la page envoie ensuite la liste de ses fichiers (message « precache »).
async function precache(urls) {
  const cache = await caches.open(APP), libs = await caches.open(LIBS), scope = self.registration.scope;
  await Promise.all([...new Set(urls)].map(async (href) => {
    try {
      const u = new URL(href, scope);
      if (isLib(u)) { // bibliothèque chargée avant la prise de contrôle : rangée comme le ferait cacheFirst
        if (await libs.match(u.href)) return;
        const r = await fetch(new Request(u.href, { mode: 'cors', credentials: 'omit' }));
        if (storable(r)) await keep(libs, u.href, r);
        return;
      }
      if (u.origin !== self.location.origin || !u.href.startsWith(scope) || /\.copc\.laz$/i.test(u.pathname)) return;
      const key = isPage({}, u) ? pageKey(u.href) : u.href;
      if (await cache.match(key, { ignoreVary: true })) return;
      const r = await fetch(u.href, { cache: 'no-cache' });
      if (storable(r) && !r.redirected) await keep(cache, key, r); // une redirection suivie serait refusée pour une navigation
    } catch { /* hors ligne ou fichier absent : on réessaiera à la prochaine visite */ }
  }));
}
self.addEventListener('install', (e) => { e.waitUntil(precache(['./']).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil(Promise.all([self.clients.claim(), caches.delete('copc-v1'), caches.delete('copc-v2')]))); // anciens caches de plages (copc-v1 : clés fausses ; copc-v2 : une entrée par requête), remplacés par copc-v3

self.addEventListener('message', (e) => { if (e.data?.type === 'precache' && Array.isArray(e.data.urls)) e.waitUntil(precache(e.data.urls.slice(0, 1500)).catch(() => {})); });

async function networkFirst(req, url) {
  const cache = await caches.open(APP), page = isPage(req, url), key = page ? pageKey(req.url) : req;
  try {
    // « no-cache » : revalidation auprès du serveur ; sans cela le cache HTTP du navigateur peut resservir des modules périmés et mélanger deux versions
    const r = await fetch(req, { cache: 'no-cache' });
    if (storable(r) && !req.headers.has('range')) keep(cache, key, r);
    return r;
  } catch (err) {
    const hit = await cache.match(key, { ignoreVary: true }) || (page ? null : await cache.match(req, { ignoreSearch: true, ignoreVary: true }));
    if (hit) return hit;
    throw err;
  }
}
async function cacheFirst(req, name) {
  const cache = await caches.open(name), hit = await cache.match(req);
  if (hit) return hit;
  // une feuille de style ou un script demandé sans CORS donnerait une réponse opaque, impossible à vérifier : on la redemande en CORS (esm.sh et unpkg l'autorisent)
  const r = await fetch(req.mode === 'no-cors' ? new Request(req.url, { mode: 'cors', credentials: 'omit' }) : req);
  if (storable(r)) keep(cache, req, r);
  return r;
}
// Fonds de carte (images de tuiles) : cache d'abord, plafonné ; une scène se rouvre ainsi avec son fond, même sans réseau
let mapPuts = 0;
async function mapFirst(req) {
  const cache = await caches.open(MAPS), hit = await cache.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok && r.status !== 206 && /^image\//i.test(r.headers.get('content-type') || '')) cache.put(req, r.clone()).then(async () => { if (++mapPuts % 50 === 0) { const ks = await cache.keys(); for (let i = 0; i < ks.length - MAX_MAPS; i++) await cache.delete(ks[i]); } }).catch(() => {});
  return r;
}
const isTile = (u) => (u.hostname === 'data.geopf.fr' && /wmts/i.test(u.pathname) && /GetTile/i.test(u.search)) || /^(tile\.openstreetmap\.org|tile\.opentopomap\.org|[abc]\.tile\.openstreetmap\.org|[abc]\.tile\.openstreetmap\.fr|[abc]\.tile-cyclosm\.openstreetmap\.fr)$/.test(u.hostname) || (u.hostname === 'server.arcgisonline.com' && /\/MapServer\/tile\//.test(u.pathname));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/\.copc\.laz$/i.test(url.pathname)) return; // dalles : réseau direct, le worker vérifie les réponses et tient son propre cache
  if (isTile(url)) { e.respondWith(mapFirst(req)); return; }
  if (url.origin === self.location.origin) { e.respondWith(networkFirst(req, url)); return; }
  if (isLib(url)) e.respondWith(cacheFirst(req, LIBS));
});
