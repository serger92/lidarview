// Service worker : l'application et ses bibliothèques s'ouvrent sans réseau, et les morceaux de dalles déjà lus sont gardés pour être rouverts hors ligne.
// - fichiers de l'application : réseau d'abord (toujours à jour), cache en secours
// - page de démarrage : réseau d'abord, rangée sans sa chaîne de requête pour se rouvrir hors ligne quelle que soit l'adresse (« ./ », index.html, ?source=pwa…)
// - bibliothèques (esm.sh, unpkg.com : adresses versionnées) : cache d'abord
// - dalles .copc.laz : lectures partielles (Range) gardées en cache, plafonnées en nombre d'entrées
const APP = 'app-v1', LIBS = 'libs-v1', DATA = 'copc-v2', MAPS = 'maps-v1', MAX_DATA = 10000, MAX_MAPS = 3000;
let puts = 0;

// Range une réponse complète ; jamais un 206 (refusé par Cache) ni une réponse opaque. Une erreur d'écriture (quota) reste sans effet.
const storable = (r) => r.status === 200 && r.type !== 'opaque';
const keep = (cache, key, r) => { try { return cache.put(key, r.clone()).catch(() => {}); } catch { return Promise.resolve(); } };
// Clé d'une page : sans chaîne de requête ni ancre, et « index.html » ramené à son dossier
const pageKey = (href) => { const u = new URL(href); u.search = ''; u.hash = ''; u.pathname = u.pathname.replace(/\/index\.html$/i, '/'); return u.href; };
const isLib = (u) => u.hostname === 'esm.sh' || u.hostname === 'unpkg.com';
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
self.addEventListener('activate', (e) => e.waitUntil(Promise.all([self.clients.claim(), caches.delete('copc-v1')]))); // copc-v1 : anciennes clés de plage fausses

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
// Les réponses 206 ne peuvent pas être mises en cache telles quelles : on les range en 200 sous une clé « URL + plage ».
// La plage va dans la chaîne de requête : le cache ignore l'ancre (#…) en comparant les adresses, toutes les plages d'une dalle se confondraient.
const dataKey = (req) => new Request(req.url + (req.url.includes('?') ? '&' : '?') + '__range=' + encodeURIComponent(req.headers.get('range') || 'all'));
async function dataFirst(req) {
  const cache = await caches.open(DATA), key = dataKey(req), hit = await cache.match(key);
  if (hit) {
    const h = new Headers(hit.headers), range = h.get('x-content-range');
    if (range) { h.set('Content-Range', range); return new Response(hit.body, { status: 206, headers: h }); }
    return hit;
  }
  const r = await fetch(req);
  if (r.status === 206) { // un 200 serait le fichier entier : on ne le garde pas en mémoire
    try {
      const copy = r.clone(), h = new Headers();
      for (const k of ['content-type', 'content-length', 'etag']) if (copy.headers.get(k)) h.set(k, copy.headers.get(k));
      if (copy.headers.get('content-range')) h.set('x-content-range', copy.headers.get('content-range'));
      cache.put(key, new Response(await copy.arrayBuffer(), { status: 200, headers: h })).then(async () => {
        if (++puts % 25 === 0) { const ks = await cache.keys(); for (let i = 0; i < ks.length - MAX_DATA; i++) await cache.delete(ks[i]); } // les plus anciennes d'abord
      }).catch(() => {});
    } catch { /* lecture interrompue ou cache plein : la réponse du réseau est rendue telle quelle */ }
  }
  return r;
}

// Fonds de carte (images de tuiles) : cache d'abord, plafonné ; une scène se rouvre ainsi avec son fond, même sans réseau
let mapPuts = 0;
async function mapFirst(req) {
  const cache = await caches.open(MAPS), hit = await cache.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok && r.status !== 206) cache.put(req, r.clone()).then(async () => { if (++mapPuts % 50 === 0) { const ks = await cache.keys(); for (let i = 0; i < ks.length - MAX_MAPS; i++) await cache.delete(ks[i]); } }).catch(() => {});
  return r;
}
const isTile = (u) => (u.hostname === 'data.geopf.fr' && /wmts/i.test(u.pathname) && /GetTile/i.test(u.search)) || /^(tile\.openstreetmap\.org|tile\.opentopomap\.org|[abc]\.tile\.openstreetmap\.org)$/.test(u.hostname);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/\.copc\.laz$/i.test(url.pathname)) { e.respondWith(dataFirst(req)); return; }
  if (isTile(url)) { e.respondWith(mapFirst(req)); return; }
  if (url.origin === self.location.origin) { e.respondWith(networkFirst(req, url)); return; }
  if (isLib(url)) e.respondWith(cacheFirst(req, LIBS));
});
