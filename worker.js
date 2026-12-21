// Worker de décodage COPC : télécharge (HTTP Range) et décompresse les nœuds hors du thread principal.
// Protocole : « open » → « opened » | « fatal » ; « load » (lot de nœuds contigus : une seule requête) → « chunk » | « error » par nœud puis « done » ;
// « cancel » annule réellement la requête d'un lot ; « throttled » prévient la page à chaque 429/503 (c'est elle qui tient la cadence et relance).
// L'en-tête et la hiérarchie des dalles sont gardés dans IndexedDB, les nœuds lus (octets compressés) dans le cache « copc-v3 » : relecture sans réseau.
import { Copc } from './vendor/esm/copc@0.0.9__bundle_target=es2022.mjs';
import * as LazPerfModule from './vendor/esm/laz-perf@0.0.7__bundle_target=es2022.mjs';
import { NODE_CACHE, MAX_NODES, HEAD_LEN, TAIL_MAX, IDLE_MS, THROTTLE_MS, RETRY_MS, nodeKey, cacheable, purgeCount, httpKind, lengthOk, byOffset, spanOf, sliceNode, subGetter, tailInfo, evlrWalk, blockSlice } from './js/copcio.js';

const createLazPerf = LazPerfModule.createLazPerf ?? LazPerfModule.default;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lazPerfP = null; // décodeur LAZ (wasm) : un échec de chargement (réseau) n'est pas gardé, le lot suivant réessaie
const lazPerfReady = () => (lazPerfP ??= Promise.resolve().then(() => createLazPerf({ locateFile: (f) => new URL('./vendor/' + f, import.meta.url).href })).catch((e) => { lazPerfP = null; throw e; }));
lazPerfReady().catch(() => {}); // chargé dès le démarrage, en parallèle de la première ouverture
const tiles = new Map(); // tileId → Promise<{ source, copc, nodes, fromCache, requests }>
const batches = new Map(); // numéro de lot → AbortController (message « cancel »)
const abs = (s) => { try { return new URL(s, self.location.href).href; } catch { return String(s); } };

// ---------- Réseau : une plage par requête, statut et longueur vérifiés, annulation réelle ----------
// Erreurs : « net » = la reprise a un sens (coupure, silence, 5xx, réponse tronquée) ; « rateLimited » = 429/503, jamais repris ici ; « cancelled » = lot annulé.
const netError = (message, extra) => Object.assign(new Error(message), { net: true }, extra);
// Lit les octets [begin, end) de l'adresse. end = null : jusqu'à la fin du fichier (queue), null rendu si elle dépasse « max » octets.
// exact = false : une réponse plus courte est admise (premier bloc d'un petit fichier). st compte les requêtes et les octets.
// onBytes(tampon, reçus) est appelé au fil de l'arrivée (206 seulement ; un 200 n'est remis qu'une fois sa longueur vérifiée).
async function rangeFetch(url, begin, end, { signal, st, exact = true, max = 0, onBytes } = {}) {
  if (signal?.aborted) throw netError('annulé', { net: false, cancelled: true });
  const ac = new AbortController(), stop = () => ac.abort();
  signal?.addEventListener('abort', stop, { once: true });
  let timer = 0, idle = false;
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => { idle = true; ac.abort(); }, IDLE_MS); }; // délai d'inactivité, réarmé à chaque attente du réseau
  try {
    arm();
    if (st) st.requests++;
    const r = await fetch(url, { headers: { Range: `bytes=${begin}-${end == null ? '' : end - 1}` }, signal: ac.signal });
    const kind = httpKind(r.status);
    if (kind === 'limited') { self.postMessage({ type: 'throttled', waitMs: THROTTLE_MS }); throw netError('HTTP ' + r.status + ' (limite de débit du serveur)', { rateLimited: true }); }
    if (kind === 'bad') throw netError('HTTP ' + r.status, { net: r.status >= 500 });
    if (kind === 'full' && end == null) throw netError('plage ignorée par le serveur', { net: false }); // le fichier entier : on n'en veut pas
    const range = r.headers.get('content-range'), cl = r.headers.has('content-length') ? +r.headers.get('content-length') : NaN; // content-range n'est lisible que si le serveur l'expose
    if (range && !range.startsWith(`bytes ${begin}-`)) throw netError('plage inattendue : ' + range, { net: false });
    if (end == null && cl > max) return null;
    const want = end == null ? (cl >= 0 ? cl : max) : end - begin;
    if (end != null && exact && cl >= 0 && cl !== want) throw netError(`longueur annoncée ${cl} au lieu de ${want}`, { net: kind === 'partial' });
    let out = new Uint8Array(want), got = 0;
    const rd = r.body?.getReader();
    if (!rd) { clearTimeout(timer); const all = new Uint8Array(await r.arrayBuffer()); if (all.length <= want) out.set(all); got = all.length; if (st) st.bytes += got; }
    while (rd) {
      arm();
      const { done, value } = await rd.read();
      clearTimeout(timer); // le temps de décodage ne compte pas comme un silence du réseau
      if (done) break;
      got += value.length;
      if (st) st.bytes += value.length;
      if (got > want) break;
      out.set(value, got - value.length);
      if (onBytes && kind === 'partial') await onBytes(out, got);
    }
    if (got > want) { if (end == null) return null; throw netError('réponse trop longue', { net: false }); }
    if (end == null ? cl >= 0 && got !== cl : !lengthOk(kind, got, want, exact, begin)) throw netError(`réponse tronquée (${got} octets sur ${want})`);
    if (got < want) out = out.subarray(0, got);
    if (onBytes && kind === 'full') await onBytes(out, got);
    return out;
  } catch (e) {
    if (signal?.aborted) throw netError('annulé', { net: false, cancelled: true });
    if (idle) throw netError(`délai dépassé (${IDLE_MS / 1000} s sans données)`);
    if (e.net !== undefined) throw e;
    throw netError(e.message || 'erreur réseau'); // coupure, hors ligne, CORS…
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); ac.abort(); } // rien ne continue de se télécharger en arrière-plan
}
// Une seule reprise, après 800 ms, pour une erreur réseau ordinaire ; un 429/503 rend la main tout de suite (la page décide de la suite)
async function retryNet(fn, signal) {
  try { return await fn(); } catch (e) {
    if (!e.net || e.rateLimited || signal?.aborted) throw e;
    await sleep(RETRY_MS);
    return fn();
  }
}
// Getter d'ouverture passé à copc : le premier bloc (64 ko) puis la queue du fichier (EVLR : hiérarchie) sont gardés en mémoire, soit 2 requêtes
// au lieu de 4 (copc redemande sinon chaque en-tête d'EVLR puis la page de hiérarchie). Toute lecture hors de ces deux blocs repart en plage simple.
function openGetter(url, st) {
  let head = null, tail = null;
  return async (b, e) => {
    if (!(b >= 0 && e >= b)) throw new Error('plage invalide');
    head ??= retryNet(() => rangeFetch(url, 0, HEAD_LEN, { st, exact: false }));
    const h = await head;
    if (e <= h.length) return h.slice(b, e);
    if (h.length < HEAD_LEN) { // fichier plus court que le premier bloc : il est entier en mémoire (copc demande toujours 64 ko d'abord)
      if (b >= h.length) throw new Error('lecture au-delà de la fin du fichier');
      return h.slice(b, h.length);
    }
    const info = tailInfo(h);
    if (info && b >= info.offset) {
      // « bytes=N- » : plage simple (pas de contrôle CORS préalable), taille du fichier inutile ; queue refusée si ses EVLR n'y tiennent pas entiers
      tail ??= retryNet(() => rangeFetch(url, info.offset, null, { st, max: TAIL_MAX }))
        .then((bytes) => (bytes && evlrWalk(bytes, info.count) ? { at: info.offset, bytes } : false), (err) => { if (err.net) throw err; return false; });
      const part = blockSlice(await tail, b, e);
      if (part) return part;
    }
    return retryNet(() => rangeFetch(url, b, e, { st })); // repli : une requête par lecture, comme avant
  };
}

// ---------- Cache IndexedDB (clé = URL de la dalle, qui contient la date d'édition) ----------
const DB = 'lidarhd', STORE = 'tiles', TTL = 30 * 24 * 3600 * 1000;
let dbP = null; // une seule connexion pour tout le worker ; rouverte si elle échoue ou se ferme
const db = () => (dbP ??= new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => { r.result.onclose = r.result.onversionchange = () => { r.result.close(); dbP = null; }; res(r.result); };
  r.onerror = () => rej(r.error);
}).catch((e) => { dbP = null; throw e; }));
async function cacheGet(key) { // entrée périmée : rendue avec old = true (secours si le réseau manque)
  try {
    const d = await db();
    return await new Promise((res) => {
      const q = d.transaction(STORE).objectStore(STORE).get(key);
      q.onsuccess = () => res(q.result ? { ...q.result, old: !(Date.now() - q.result.t < TTL) } : null);
      q.onerror = () => res(null);
    });
  } catch { return null; }
}
async function cachePut(key, value) {
  try {
    const d = await db();
    d.transaction(STORE, 'readwrite').objectStore(STORE).put({ ...value, t: Date.now() }, key);
  } catch { /* cache indisponible ou objet non clonable : on s'en passe */ }
}

// ---------- Cache hors ligne par nœud (Cache API) : la clé ne dépend pas du découpage en lots ----------
let nodeCacheP = null, puts = 0, purging = false;
const nodeCache = (url) => (typeof caches === 'undefined' || !cacheable(url) ? null : (nodeCacheP ??= caches.open(NODE_CACHE).catch(() => { nodeCacheP = null; return null; })));
async function nodeRead(cache, key, length) {
  try {
    const r = await cache.match(key);
    if (!r) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.length === length) return bytes;
    cache.delete(key).catch(() => {}); // entrée tronquée : jamais décodée
  } catch { /* cache illisible : on passe par le réseau */ }
  return null;
}
async function nodePurge(cache, max) { // les plus anciennes d'abord ; max < 1 : fraction à garder (cache plein)
  if (purging) return;
  purging = true;
  try {
    const ks = await cache.keys(), n = purgeCount(ks.length, max < 1 ? ks.length * max : max);
    for (let i = 0; i < n; i++) await cache.delete(ks[i]);
  } catch { /* sans effet */ } finally { purging = false; }
}
function nodeWrite(cache, key, bytes) { // sans attendre ; les octets sont copiés par Response
  try {
    cache.put(key, new Response(bytes, { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) } }))
      .then(() => { if (++puts % 40 === 0) nodePurge(cache, MAX_NODES); }, () => nodePurge(cache, 0.8)); // écriture refusée (quota) : on fait de la place
  } catch { /* sans effet */ }
}

// Ouvre une dalle : en-tête + hiérarchie complète, depuis IndexedDB sinon en 2 requêtes
function getTile(id, rawSource) {
  if (!tiles.has(id)) {
    const p = (async () => {
      const source = abs(rawSource), st = { requests: 0, bytes: 0 };
      const hit = await cacheGet(rawSource);
      if (hit && !hit.old) return { source, copc: hit.copc, nodes: hit.nodes, fromCache: true, requests: 0 };
      try {
        const get = openGetter(source, st), copc = await Copc.create(get), nodes = {};
        const pending = [copc.info.rootHierarchyPage], seen = new Set();
        while (pending.length) {
          const next = pending.pop(), key = next.pageOffset;
          if (seen.has(key)) continue; // une page qui se référence elle-même ne doit pas boucler
          if (seen.size >= 5000 || Object.keys(nodes).length > 2e6) throw new Error('hiérarchie anormalement grande');
          seen.add(key);
          const page = await Copc.loadHierarchyPage(get, next);
          Object.assign(nodes, page.nodes);
          pending.push(...Object.values(page.pages));
        }
        cachePut(rawSource, { copc, nodes });
        return { source, copc, nodes, fromCache: false, requests: st.requests };
      } catch (e) {
        if (hit?.copc && hit.nodes) return { source, copc: hit.copc, nodes: hit.nodes, fromCache: true, requests: st.requests }; // l'adresse porte la date d'édition : une entrée ancienne reste juste
        throw Object.assign(e, { requests: st.requests });
      }
    })();
    p.catch(() => tiles.delete(id)); // un échec ne reste pas en cache
    tiles.set(id, p);
  }
  return tiles.get(id);
}

async function openTile(data) {
  const tile = await getTile(data.tileId, data.source), { copc, nodes, fromCache, requests } = tile;
  tile.requests = 0; // déclarées une seule fois : la page rend ses jetons si rien n'a été demandé au réseau
  self.postMessage({
    type: 'opened',
    tileId: data.tileId,
    fromCache,
    requests,
    header: { min: copc.header.min, max: copc.header.max, pointCount: copc.header.pointCount, extra: Object.fromEntries(Object.entries(copc.header).filter(([, v]) => typeof v === 'number' || typeof v === 'string')) },
    cube: copc.info.cube,
    nodes,
    copc, // clonable : la page le joint aux lots, les autres workers n'ont pas à rouvrir la dalle
  });
}

function extract(view, origin) {
  const n = view.pointCount;
  const X = view.getter('X'), Y = view.getter('Y'), Z = view.getter('Z');
  const C = view.getter('Classification');
  const I = view.getter('Intensity');
  const hasRgb = 'Red' in view.dimensions;
  const R = hasRgb && view.getter('Red'), G = hasRgb && view.getter('Green'), B = hasRgb && view.getter('Blue');
  const dims = view.dimensions, RN = 'ReturnNumber' in dims && view.getter('ReturnNumber'), NR = 'NumberOfReturns' in dims && view.getter('NumberOfReturns');
  const SA = 'ScanAngleRank' in dims ? view.getter('ScanAngleRank') : 'ScanAngle' in dims ? view.getter('ScanAngle') : null; // angle de balayage, déjà en degrés (copc applique 0,006 aux formats 6 et plus)
  const ret = new Uint8Array(n), ang = new Int8Array(n); // retour (bits 0-3) et nombre de retours (bits 4-7) ; angle de balayage
  const pos = new Float32Array(n * 3), cls = new Uint8Array(n), rgb = new Uint8Array(n * 3), inten = new Uint16Array(n);
  let maxInten = 1;
  for (let i = 0; i < n; i++) {
    pos[3 * i] = X(i) - origin[0];
    pos[3 * i + 1] = Y(i) - origin[1];
    pos[3 * i + 2] = Z(i) - origin[2];
    cls[i] = C(i);
    inten[i] = I(i);
    if (RN) ret[i] = (RN(i) & 15) | ((NR ? Math.min(15, NR(i)) : 0) << 4);
    if (SA) ang[i] = Math.max(-127, Math.min(127, Math.round(SA(i))));
    if (inten[i] > maxInten) maxInten = inten[i];
    if (hasRgb) {
      const r = R(i), g = G(i), b = B(i);
      const sh = r > 255 || g > 255 || b > 255 ? 8 : 0; // 16 bits → 8 bits
      rgb[3 * i] = r >> sh; rgb[3 * i + 1] = g >> sh; rgb[3 * i + 2] = b >> sh;
    }
  }
  return { n, pos, cls, rgb, inten, ret, ang, maxInten, hasRgb };
}

// Lot de nœuds d'une même dalle : cache par nœud d'abord, puis UNE requête couvrant ce qui manque, décodée nœud par nœud au fil de l'arrivée
async function loadBatch(data, ac) {
  const sig = ac.signal, st = { requests: 0, bytes: 0 };
  const items = [...data.nodes].sort(byOffset), todo = new Set(items); // todo : nœuds sans réponse envoyée
  const tick = () => sleep(0); // rend la main entre deux décodages : un « cancel » peut passer
  let cached = 0, failure = null;
  try {
    const lazPerf = await lazPerfReady(), url = abs(data.source);
    let copc = data.copc;
    if (!copc) { const t = await getTile(data.tileId, data.source); copc = t.copc; st.requests += t.requests; t.requests = 0; } // repli : dalle rouverte ici
    // Décode un nœud depuis ses octets compressés (jamais le réseau) et l'envoie ; lève une erreur si le décodage échoue
    const deliver = async (it, bytes) => {
      const view = await Copc.loadPointDataView(subGetter(bytes, it.node.pointDataOffset), copc, it.node, { lazPerf });
      const chunk = extract(view, data.origin);
      todo.delete(it);
      self.postMessage({ type: 'chunk', id: it.id, chunk }, [chunk.pos.buffer, chunk.cls.buffer, chunk.rgb.buffer, chunk.inten.buffer, chunk.ret.buffer, chunk.ang.buffer]);
    };
    const cache = await nodeCache(url);
    if (cache && !sig.aborted) {
      const hits = await Promise.all(items.map((it) => nodeRead(cache, nodeKey(url, it.node), it.node.pointDataLength)));
      for (let i = 0; i < items.length && !sig.aborted; i++) {
        if (!hits[i]) continue;
        try { await deliver(items[i], hits[i]); cached++; } catch { cache.delete(nodeKey(url, items[i].node)).catch(() => {}); } // entrée abîmée : relue sur le réseau
        hits[i] = null;
        await tick();
      }
    }
    // Nœuds complets dans le tampon : décodés tout de suite. Une erreur de décodage ne concerne que son nœud et n'est pas reprise.
    const pump = async (buf, got, begin) => {
      for (const it of items) {
        if (sig.aborted) return;
        if (!todo.has(it)) continue;
        const bytes = sliceNode(buf, begin, got, it.node);
        if (!bytes) break; // la suite n'est pas encore arrivée
        try { await deliver(it, bytes); if (cache) nodeWrite(cache, nodeKey(url, it.node), bytes); } catch (e) {
          todo.delete(it);
          self.postMessage({ type: 'error', id: it.id, message: 'décodage : ' + (e?.message || e), throttled: false });
        }
        await tick();
      }
    };
    // La reprise ne redemande que ce qui n'a pas encore été livré
    await retryNet(() => { const s = sig.aborted ? null : spanOf(todo); return s ? rangeFetch(url, s.begin, s.end, { signal: sig, st, onBytes: (buf, got) => pump(buf, got, s.begin) }) : null; }, sig);
  } catch (e) { failure = e; }
  if (!sig.aborted) for (const it of todo) self.postMessage({ type: 'error', id: it.id, message: failure?.message || 'nœud non reçu', throttled: !!failure?.rateLimited });
  batches.delete(data.batch);
  self.postMessage({ type: 'done', batch: data.batch, requests: st.requests, bytes: st.bytes, cached });
}

self.onmessage = ({ data }) => {
  if (data.type === 'open') {
    openTile(data).catch((e) => self.postMessage({ type: 'fatal', tileId: data.tileId, message: e?.message || String(e), throttled: !!e?.rateLimited, requests: e?.requests || 0 }));
  } else if (data.type === 'load') {
    const ac = new AbortController();
    batches.set(data.batch, ac); // enregistré avant toute attente : un « cancel » immédiat est pris en compte
    loadBatch(data, ac);
  } else if (data.type === 'cancel') {
    batches.get(data.batch)?.abort(); // lot inconnu ou déjà fini : sans effet
  }
};
