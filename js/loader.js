// Chargement COPC multi-dalles : pool de workers + sélection des nœuds selon la caméra.
import { rememberTiles } from './recent.js';
import { noteTileOpened } from './usage.js';
import { makeTracker, loadLine } from './loadstats.js';
import { getLang } from './i18n.js';
import { showLoadingPopup, hideLoadingPopup, popupProgress } from './loadingpopup.js';
import { $, status, unionBox } from './util.js';
import { state, hooks } from './state.js';
import { planStep, dropNode } from './planner.js';
import { mergeIncremental, toStore } from './merge.js';
import { adv } from './adv.js';
import { applyOutliers } from './outliers.js';

const NWORKERS = Math.min(4, navigator.hardwareConcurrency || 2);
const MIN_PX = [160, 100, 60, 36, 20]; // taille minimale d'un nœud à l'écran (px) selon le curseur « Détail »

const tracker = makeTracker();
export function setProgress(r, pts) {
  popupProgress(r);
  if (pts != null && $('loadpop-info')) $('loadpop-info').textContent = loadLine(tracker.update(performance.now(), pts, r), getLang() === 'fr' ? 'fr' : getLang());
  $('progress').hidden = false;
  $('progress').firstElementChild.style.width = Math.round(Math.min(Math.max(r, 0.03), 1) * 100) + '%';
}

export function stopSession() {
  tracker.reset();
  state.loadToken++;
  if (state.session) state.session.pool.forEach((w) => w.terminate());
  state.session = null;
  $('progress').hidden = true;
  hideLoadingPopup();
}

// tiles : [{ id, source (URL), bbox [xmin, ymin, xmax, ymax] en Lambert-93 }]
export function openTiles(tiles, label) {
  stopSession();
  hooks.showViewer();
  showLoadingPopup();
  rememberTiles(tiles, label); noteTileOpened(label);
  status(`Ouverture ${label}…`);
  const pool = Array.from({ length: NWORKERS }, () => new Worker(new URL('../worker.js', import.meta.url), { type: 'module' }));
  const bbs = tiles.map((t) => t.bbox).filter(Boolean);
  state.tileBoxes = bbs;
  state.tileBox = bbs.length ? unionBox(bbs) : null;
  const box = state.tileBox;
  const S = (state.session = {
    label, pool, tiles: new Map(tiles.map((t) => [t.id, { ...t, state: 'queued', tries: 0, points: 0 }])), nodes: new Map(), load: pool.map(() => 0),
    loadedPts: 0, loadedCount: 0, inflight: 0, inflightPts: 0,
    loading: new Set(), opening: tiles.length, total: 0, zMin: Infinity, zMax: -Infinity, visPts: 0,
    origin: box ? [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2, null] : null,
    first: true, dirty: false, planTimer: 0, rebuildTimer: 0, openQueue: [], openIdx: 0, failed: [], rounds: 0,
  });
  S.openQueue = [...S.tiles.values()];
  pool.forEach((w, i) => {
    w.onmessage = (e) => onWorkerMessage(S, i, e.data);
    w.onerror = (e) => state.session === S && status('Erreur worker : ' + (e.message || 'chargement impossible'));
  });
  for (let i = 0; i < NWORKERS; i++) openNext(S); // ouvertures étalées : le serveur IGN limite le débit
  if (tiles.length > 1) $('budget').value = tiles.length >= 16 ? '15000000' : tiles.length >= 4 ? '6000000' : '2000000'; // budget adapté au nombre de dalles
  setProgress(0.03);
  hooks.tilesChanged();
}

function openNext(S) {
  const t = S.openQueue.shift();
  if (!t) return;
  t.state = 'opening';
  S.pool[S.openIdx++ % NWORKERS].postMessage({ type: 'open', tileId: t.id, source: t.source });
  hooks.tilesChanged();
}

function onWorkerMessage(S, wi, m) {
  if (state.session !== S) return;
  if (m.type === 'opened') {
    S.opening--; openNext(S);
    const t = S.tiles.get(m.tileId);
    t.state = m.fromCache ? 'cache' : 'ready'; t.points = m.header.pointCount; t.extra = m.header.extra || {};
    const [minx, miny, minz] = m.header.min, [maxx, maxy, maxz] = m.header.max;
    if (!S.origin) S.origin = [(minx + maxx) / 2, (miny + maxy) / 2, minz];
    if (S.origin[2] == null) S.origin[2] = minz;
    if (!state.tileBoxes.length || !state.tileBox) { state.tileBoxes = [[minx, miny, maxx, maxy]]; state.tileBox = state.tileBoxes[0]; }
    const [ox, oy, oz] = S.origin, tb = state.tileBox;
    S.zMin = Math.min(S.zMin, minz - oz); S.zMax = Math.max(S.zMax, maxz - oz);
    S.total += m.header.pointCount;
    S.radius = Math.max(Math.abs(tb[0] - ox), Math.abs(tb[2] - ox), Math.abs(tb[1] - oy), Math.abs(tb[3] - oy));
    const cube = m.cube, size0 = cube[3] - cube[0], local = new Map();
    for (const [key, node] of Object.entries(m.nodes)) {
      if (!node.pointCount) continue;
      const [d, x, y, z] = key.split('-').map(Number);
      const sz = size0 / 2 ** d, id = m.tileId + '/' + key;
      const n = {
        id, tile: m.tileId, key, node, d, x, y, z, s: sz, n: node.pointCount,
        cx: cube[0] + (x + 0.5) * sz - ox, cy: cube[1] + (y + 0.5) * sz - oy, cz: cube[2] + (z + 0.5) * sz - oz,
        status: 'idle', fails: 0, kids: 0, chunk: null, px: 0, vis: true, parent: null,
      };
      S.nodes.set(id, n); local.set(key, n);
    }
    for (const n of local.values()) n.parent = local.get(`${n.d - 1}-${n.x >> 1}-${n.y >> 1}-${n.z >> 1}`) || null;
    hooks.tilesChanged();
    schedulePlan(0);
  } else if (m.type === 'chunk') {
    const n = S.nodes.get(m.id);
    if (n.status !== 'loading') return; // déjà relancé par le garde-fou
    S.loading.delete(n); S.load[n.wi]--; S.inflight--; S.inflightPts -= n.n;
    n.chunk = m.chunk; n.status = 'loaded';
    S.loadedPts += n.n; S.loadedCount++; S.dirty = true;
    if (n.parent) n.parent.kids++;
    scheduleRebuild();
    schedulePlan(30);
  } else if (m.type === 'error') {
    const n = S.nodes.get(m.id);
    if (n.status !== 'loading') return;
    S.loading.delete(n); S.load[n.wi]--; S.inflight--; S.inflightPts -= n.n;
    n.status = 'idle'; n.fails++;
    schedulePlan(500);
  } else if (m.type === 'fatal') {
    const t = S.tiles.get(m.tileId);
    if (++t.tries < 3) { t.state = 'retry'; S.openQueue.push(t); hooks.tilesChanged(); setTimeout(() => state.session === S && openNext(S), 2000 * t.tries); return; } // nouvelle tentative plus tard
    t.state = 'failed';
    S.opening--; S.failed.push(m.tileId); openNext(S);
    status(`${S.failed.length} dalle(s) indisponible(s) : ${m.tileId} (${m.message})`);
    hooks.tilesChanged();
    schedulePlan(0);
  }
}

export function schedulePlan(ms = 150) {
  const S = state.session;
  if (!S || S.planTimer) return;
  S.planTimer = setTimeout(() => { S.planTimer = 0; if (state.session === S) plan(S); }, ms);
}
function scheduleRebuild() {
  const S = state.session;
  if (!S || S.rebuildTimer) return;
  S.rebuildTimer = setTimeout(() => { S.rebuildTimer = 0; if (state.session === S) doRebuild(S); }, 400);
}

function plan(S) {
  if (!S.origin || !S.nodes.size) { if (S.opening === 0) $('progress').hidden = true; return; }
  // Garde-fou : un nœud « en chargement » depuis plus de 45 s est relancé (requête perdue)
  const now = performance.now();
  for (const n of S.loading) {
    if (now - n.t0 < 45000) continue;
    S.loading.delete(n); S.load[n.wi]--; S.inflight--; S.inflightPts -= n.n;
    n.status = 'idle'; n.fails++;
  }
  const deck = state.deck;
  const vp = deck?.getViewports?.()[0];
  const W = deck?.width || 0, H = deck?.height || 0;
  const useView = !!vp && W > 0 && state.fitted;
  const k = +$('zscale').value, minPx = MIN_PX[+$('detail').value - 1] ?? 60, budget = +$('budget').value;

  const project = useView
    ? (n) => {
        const a = vp.project([n.cx, n.cy, n.cz * k]), b = vp.project([n.cx + n.s, n.cy, n.cz * k]);
        const px = Math.hypot(b[0] - a[0], b[1] - a[1]);
        return { px, vis: a[0] > -px && a[0] < W + px && a[1] > -px && a[1] < H + px };
      }
    : (n) => ({ px: 1000 / 2 ** n.d, vis: true });

  const res = planStep(S, { project, minPx, budget, maxInflight: NWORKERS * 2 }, {
    dispatch(n) {
      const wi = S.load.indexOf(Math.min(...S.load)); S.load[wi]++;
      n.wi = wi; n.t0 = performance.now(); S.loading.add(n);
      S.pool[wi].postMessage({ type: 'load', id: n.id, tileId: n.tile, source: S.tiles.get(n.tile).source, node: n.node, origin: S.origin });
    },
  });

  if (res.evicted) scheduleRebuild();
  if (Math.abs(res.visPts - S.visPts) > 0.1 * Math.max(S.visPts, 1)) { S.visPts = res.visPts; hooks.refresh(); } // taille automatique des points
  if (S.inflight > 0) schedulePlan(5000); // laisse le garde-fou s'exécuter
  setProgress((S.loadedPts + S.inflightPts) / Math.min(budget, S.total || budget), S.loadedPts + S.inflightPts);

  if (S.inflight === 0 && res.dispatched === 0 && S.opening === 0) { // plus rien à faire : la vue est complète
    $('progress').hidden = true;
    if (S.dirty) {
      S.dirty = false;
      clearTimeout(S.rebuildTimer); S.rebuildTimer = 0;
      doRebuild(S);
      const first = S.first; S.first = false;
      hooks.onSettle(first);
    }
    if (!S.opening) hideLoadingPopup(); // la vue est complète (ou plus rien ne viendra)
    if (S.failed.length && S.rounds < 2) { // dalles refusées par le serveur (limitation de débit) : on retente plus tard
      S.rounds++;
      const ids = S.failed.splice(0);
      S.opening += ids.length;
      for (const id of ids) { const t = S.tiles.get(id); t.tries = 0; t.state = 'retry'; S.openQueue.push(t); }
      status(`Nouvel essai de ${ids.length} dalle(s) dans 6 s…`);
      setProgress(0.5);
      hooks.tilesChanged();
      setTimeout(() => { if (state.session === S) for (let i = 0; i < Math.min(NWORKERS, ids.length); i++) openNext(S); }, 6000);
    }
  }
}

function doRebuild(S) {
  const loaded = [];
  for (const n of S.nodes.values()) if (n.chunk) loaded.push(n);
  if (!loaded.length) return;
  S.merged = mergeIncremental(S.merged, loaded); // ajoute seulement les nouveaux blocs tant que rien n'est déchargé
  const store = (state.store = toStore(S.merged, S.zMin, S.zMax));
  store.origin = S.origin; store.radius = S.radius;
  applyOutliers(store, adv.outliers);
  const name = S.tiles.size > 1 ? `${S.tiles.size} dalles` : S.label;
  status(`${name} — ${(S.loadedPts / 1e6).toFixed(2)} M points affichés sur ${(S.total / 1e6).toFixed(1)} M · ${S.loadedCount} nœuds${S.failed.length ? ` · ${S.failed.length} dalle(s) indisponible(s)` : ''}`);
  hooks.fit(store);
  hooks.render();
}

export { dropNode };
