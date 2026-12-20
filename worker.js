// Worker de décodage COPC : télécharge (HTTP Range) et décompresse les nœuds hors du thread principal.
// Plusieurs dalles : chaque dalle est ouverte à la demande puis gardée en cache dans le worker.
// L'en-tête et la hiérarchie des dalles distantes sont aussi mis en cache dans IndexedDB (ouverture quasi instantanée ensuite).
import { Copc } from 'https://esm.sh/copc@0.0.9';
import * as LazPerfModule from 'https://esm.sh/laz-perf@0.0.7';

const createLazPerf = LazPerfModule.createLazPerf ?? LazPerfModule.default;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lazPerfReady = createLazPerf({ locateFile: (f) => 'https://unpkg.com/laz-perf@0.0.7/lib/' + f });
const tiles = new Map(); // tileId → Promise<{ source, copc, nodes? }>

// Le serveur coupe parfois une connexion HTTP/2 ou renvoie une page d'erreur : on réessaie quelques fois
async function retry(fn) {
  for (let a = 0; ; a++) {
    try {
      // une requête qui ne répond jamais est abandonnée au bout de 15 s (la requête elle-même ne peut pas être annulée)
      return await Promise.race([fn(), sleep(15000).then(() => { throw new Error('délai dépassé'); })]);
    } catch (e) { if (a >= 4) throw e; await sleep(700 * (a + 1)); }
  }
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
async function cacheGet(key) {
  try {
    const d = await db();
    return await new Promise((res) => {
      const q = d.transaction(STORE).objectStore(STORE).get(key);
      q.onsuccess = () => res(q.result && Date.now() - q.result.t < TTL ? q.result : null);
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

function getTile(id, rawSource) {
  if (!tiles.has(id)) {
    const p = (async () => {
      const source = rawSource;
      const cached = await cacheGet(rawSource);
      if (cached) return { source, copc: cached.copc, nodes: cached.nodes, fromCache: true };
      return { source, copc: await retry(() => Copc.create(source)) };
    })();
    p.catch(() => tiles.delete(id)); // un échec ne reste pas en cache
    tiles.set(id, p);
  }
  return tiles.get(id);
}

async function openTile(data) {
  const tile = await getTile(data.tileId, data.source);
  const { source, copc } = tile;
  let nodes = tile.nodes;
  if (!nodes) {
    nodes = {};
    const pending = [copc.info.rootHierarchyPage];
    while (pending.length) {
      const page = await retry(() => Copc.loadHierarchyPage(source, pending.pop()));
      Object.assign(nodes, page.nodes);
      pending.push(...Object.values(page.pages));
    }
    cachePut(data.source, { copc, nodes });
  }
  self.postMessage({
    type: 'opened',
    tileId: data.tileId,
    fromCache: !!tile.fromCache,
    header: { min: copc.header.min, max: copc.header.max, pointCount: copc.header.pointCount, extra: Object.fromEntries(Object.entries(copc.header).filter(([, v]) => typeof v === 'number' || typeof v === 'string')) },
    cube: copc.info.cube,
    nodes,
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
  const SA = 'ScanAngleRank' in dims ? view.getter('ScanAngleRank') : 'ScanAngle' in dims ? view.getter('ScanAngle') : null, saK = 'ScanAngle' in dims ? 0.006 : 1; // angle de balayage en degrés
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
    if (SA) ang[i] = Math.max(-127, Math.min(127, Math.round(SA(i) * saK)));
    if (inten[i] > maxInten) maxInten = inten[i];
    if (hasRgb) {
      const r = R(i), g = G(i), b = B(i);
      const sh = r > 255 || g > 255 || b > 255 ? 8 : 0; // 16 bits → 8 bits
      rgb[3 * i] = r >> sh; rgb[3 * i + 1] = g >> sh; rgb[3 * i + 2] = b >> sh;
    }
  }
  return { n, pos, cls, rgb, inten, ret, ang, maxInten, hasRgb };
}

self.onmessage = async ({ data }) => {
  if (data.type === 'open') {
    try { await openTile(data); } catch (e) { self.postMessage({ type: 'fatal', tileId: data.tileId, message: e.message }); }
  } else if (data.type === 'load') {
    try {
      const { source, copc } = await getTile(data.tileId, data.source);
      const lazPerf = await lazPerfReady;
      const view = await retry(() => Copc.loadPointDataView(source, copc, data.node, { lazPerf }));
      const chunk = extract(view, data.origin);
      self.postMessage({ type: 'chunk', id: data.id, chunk }, [chunk.pos.buffer, chunk.cls.buffer, chunk.rgb.buffer, chunk.inten.buffer, chunk.ret.buffer, chunk.ang.buffer]);
    } catch (e) {
      self.postMessage({ type: 'error', id: data.id, message: e.message });
    }
  }
};
