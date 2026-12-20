// Service worker : l'application et ses bibliothèques s'ouvrent sans réseau, et les morceaux de dalles déjà lus sont gardés pour être rouverts hors ligne.
// - fichiers de l'application : réseau d'abord (toujours à jour), cache en secours
// - bibliothèques (esm.sh) : cache d'abord
// - dalles .copc.laz : lectures partielles (Range) gardées en cache, plafonnées en nombre d'entrées
const APP = 'app-v1', LIBS = 'libs-v1', DATA = 'copc-v1', MAPS = 'maps-v1', MAX_DATA = 10000, MAX_MAPS = 3000;
let puts = 0;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function networkFirst(req) {
  const cache = await caches.open(APP);
  try {
    const r = await fetch(req);
    if (r.status === 200) cache.put(req, r.clone()).catch(() => {}); // un 206 ne peut pas être mis en cache
    return r;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw err;
  }
}
async function cacheFirst(req, name) {
  const cache = await caches.open(name), hit = await cache.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.status === 200) cache.put(req, r.clone()).catch(() => {});
  return r;
}
// Les réponses 206 ne peuvent pas être mises en cache telles quelles : on les range en 200 sous une clé « URL + plage ».
const dataKey = (req) => new Request(req.url + '#range=' + (req.headers.get('range') || 'all'));
async function dataFirst(req) {
  const cache = await caches.open(DATA), key = dataKey(req), hit = await cache.match(key);
  if (hit) {
    const h = new Headers(hit.headers), range = h.get('x-content-range');
    if (range) { h.set('Content-Range', range); return new Response(hit.body, { status: 206, headers: h }); }
    return hit;
  }
  const r = await fetch(req);
  if (r.status === 206) { // un 200 serait le fichier entier : on ne le garde pas en mémoire
    const copy = r.clone(), h = new Headers();
    for (const k of ['content-type', 'content-length', 'etag']) if (copy.headers.get(k)) h.set(k, copy.headers.get(k));
    if (copy.headers.get('content-range')) h.set('x-content-range', copy.headers.get('content-range'));
    cache.put(key, new Response(await copy.arrayBuffer(), { status: 200, headers: h })).then(async () => {
      if (++puts % 25 === 0) { const ks = await cache.keys(); for (let i = 0; i < ks.length - MAX_DATA; i++) await cache.delete(ks[i]); } // les plus anciennes d'abord
    }).catch(() => {});
  }
  return r;
}

// Fonds de carte (images de tuiles) : cache d'abord, plafonné ; une scène se rouvre ainsi avec son fond, même sans réseau
let mapPuts = 0;
async function mapFirst(req) {
  const cache = await caches.open(MAPS), hit = await cache.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) cache.put(req, r.clone()).then(async () => { if (++mapPuts % 50 === 0) { const ks = await cache.keys(); for (let i = 0; i < ks.length - MAX_MAPS; i++) await cache.delete(ks[i]); } }).catch(() => {});
  return r;
}
const isTile = (u) => (u.hostname === 'data.geopf.fr' && /wmts/i.test(u.pathname) && /GetTile/i.test(u.search)) || /^(tile\.openstreetmap\.org|tile\.opentopomap\.org|[abc]\.tile\.openstreetmap\.org)$/.test(u.hostname);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/\.copc\.laz$/i.test(url.pathname)) { e.respondWith(dataFirst(req)); return; }
  if (isTile(url)) { e.respondWith(mapFirst(req)); return; }
  if (url.origin === self.location.origin) { e.respondWith(networkFirst(req)); return; }
  if (url.hostname === 'esm.sh') e.respondWith(cacheFirst(req, LIBS));
});
