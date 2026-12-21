// Chargement COPC multi-dalles : pool de workers + sélection des nœuds selon la caméra.
//
// Le serveur de l'IGN limite le NOMBRE de requêtes (voir ratelimit.js), pas le débit. D'où trois règles :
//  - les nœuds demandés sont regroupés en plages contiguës du fichier (batch.js) : un lot = une requête, un lot par worker libre ;
//  - toutes les requêtes (ouvertures, lots, préchauffage) puisent dans le même seau à jetons, tenu ici et non dans les workers ;
//  - un refus (429 ou 503) met tout le monde en pause, sans compter d'échec ; un échec réel est retenté après une attente croissante.
//
// Messages page → worker : open { tileId, source } · load { batch, tileId, source, copc, origin, nodes: [{ id, node }] } · cancel { batch }
// Messages worker → page : opened · fatal · chunk { id } · error { id, throttled } · done { batch, requests, bytes, cached } · throttled { waitMs }
import { rememberTiles } from './recent.js';
import { noteTileOpened } from './usage.js';
import { makeTracker, loadLine, progressOf, pauseLine, newNet, detailRows } from './loadstats.js';
import { getLang } from './i18n.js';
import { showLoadingPopup, hideLoadingPopup, popupProgress } from './loadingpopup.js';
import { $, status, unionBox } from './util.js';
import { state, hooks } from './state.js';
import { planStep, dropNode, releaseNode, failNode, landNode } from './planner.js';
import { groupRuns, MAX_RUN_BYTES } from './batch.js';
import { ignBucket as bucket, RATE } from './ratelimit.js';
import { mergeIncremental, toStore } from './merge.js';
import { adv } from './adv.js';
import { applyOutliers } from './outliers.js';
import { autoBudget, deviceClassNow } from './perfcore.js';

const NWORKERS = Math.min(4, navigator.hardwareConcurrency || 2);
const MIN_PX = [160, 100, 60, 36, 20]; // taille minimale d'un nœud à l'écran (px) selon le curseur « Détail »
const MAX_INFLIGHT_BYTES = NWORKERS * MAX_RUN_BYTES; // octets demandés et pas encore reçus (16 Mo avec 4 workers)
const WATCHDOG_MS = 90000; // lot muet (ni bloc ni erreur) depuis ce délai : annulé puis relancé. Le worker a son propre délai, plus court
const OPEN_WATCHDOG_MS = 90000; // ouverture restée sans réponse (worker planté ou jamais démarré) : comptée comme un échec
const TILE_RETRY_MS = [2000, 5000, 15000, 30000, 60000]; // attente avant de rouvrir une dalle en échec
const TILE_FAILED_AFTER = 3; // échecs à partir desquels la dalle est dite « indisponible » (elle reste retentée, sans bloquer la vue)
const PENDING = { queued: 1, retry: 1, failed: 1 }; // états d'une dalle encore à ouvrir
const isRemote = (src) => typeof src === 'string' && /^https?:/i.test(src);
let batchSeq = 0;

const tracker = makeTracker();
export function setProgress(r, pts) {
  popupProgress(r);
  if (pts != null && !state.session?.pauseShown && $('loadpop-info')) $('loadpop-info').textContent = loadLine(tracker.update(performance.now(), pts, r), getLang() === 'fr' ? 'fr' : getLang());
  const S = state.session, more = $('loadpop-more');
  if (S && more && more.open) {
    const lang = getLang() === 'fr' ? 'fr' : getLang(), tiles = [...S.tiles.values()];
    $('loadpop-rows').innerHTML = detailRows({ net: S.net, tilesOpen: tiles.filter((t) => t.state === 'ready' || t.state === 'cache').length, tilesTotal: tiles.length, nodes: S.loadedCount }, lang).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
  }
  $('progress').hidden = false;
  $('progress').firstElementChild.style.width = Math.round(Math.min(Math.max(r, 0.03), 1) * 100) + '%';
}

export function stopSession() {
  tracker.reset();
  state.loadToken++;
  const S = state.session;
  if (S) {
    clearTimeout(S.planTimer); clearTimeout(S.rebuildTimer);
    // session remplacée : on annule les téléchargements en cours (ils ne serviraient plus à rien), puis on arrête les workers
    for (const b of S.batches.values()) S.pool[b.wi].postMessage({ type: 'cancel', batch: b.id });
    const pool = S.pool;
    if (S.batches.size) setTimeout(() => pool.forEach((w) => w.terminate()), 200); // laisse au worker le temps d'annuler proprement
    else pool.forEach((w) => w.terminate());
  }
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
  // distance au centre de l'emprise : la dalle la plus proche du centre est ouverte (donc affichée) la première
  const dist = (t) => (box && t.bbox ? Math.hypot((t.bbox[0] + t.bbox[2] - box[0] - box[2]) / 2, (t.bbox[1] + t.bbox[3] - box[1] - box[3]) / 2) : 0);
  const S = (state.session = {
    label, pool, nodes: new Map(),
    tiles: new Map(tiles.map((t) => [t.id, { ...t, state: 'queued', tries: 0, points: 0, busy: false, retryAt: 0, paid: 0, wi: 0, copc: null, dist: dist(t) }])),
    busy: pool.map(() => null), // lot en cours de chaque worker (un seul à la fois)
    opens: pool.map(() => 0), // ouvertures en cours de chaque worker
    batches: new Map(), // lots en vol : numéro → { id, wi, nodes (pas encore livrés), tLast, landed }
    inflightBytes: 0, backlog: 0, turn: 'open', pausedUntil: 0, pauseShown: false, prog: 0, net: newNet(),
    loadedPts: 0, loadedCount: 0, inflight: 0, inflightPts: 0,
    opening: tiles.length, total: 0, zMin: Infinity, zMax: -Infinity, visPts: 0,
    origin: box ? [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2, null] : null,
    first: true, dirty: false, planTimer: 0, planAt: Infinity, rebuildTimer: 0, failed: [],
  });
  pool.forEach((w, i) => {
    w.onmessage = (e) => onWorkerMessage(S, i, e.data);
    w.onerror = (e) => {
      if (state.session !== S) return;
      status('Erreur worker : ' + (e.message || 'chargement impossible'));
      // ce worker ne répondra sans doute pas à ce qu'on lui a confié : on le reprend tout de suite au lieu d'attendre les garde-fous
      const now = performance.now();
      for (const t of S.tiles.values()) if (t.busy && t.wi === i) tileFailed(S, t, 'erreur du worker', now);
      const b = S.batches.get(S.busy[i]);
      if (b) dropBatch(S, b, now);
      recount(S); hooks.tilesChanged(); schedulePlan(0);
    };
  });
  if (tiles.length > 1) $('budget').value = String(autoBudget(tiles.length, deviceClassNow())); // budget adapté au nombre de dalles et à l'appareil
  setProgress(0.03);
  hooks.tilesChanged();
  plan(S); // premières ouvertures, autant que le seau à jetons le permet
}

// ---------- Ouverture des dalles ----------
function recount(S) { // dalles encore attendues (elles retiennent la fin du chargement) et dalles indisponibles (elles ne la retiennent pas)
  let opening = 0; const failed = [];
  for (const t of S.tiles.values()) { if (t.state === 'failed') failed.push(t.id); else if (t.state === 'queued' || t.state === 'opening' || t.state === 'retry') opening++; }
  S.opening = opening; S.failed = failed;
}

// Ouvre la prochaine dalle. Renvoie 0 si la demande est partie, un délai (ms) si le seau à jetons fait attendre, -1 s'il n'y a rien à ouvrir
function tryOpen(S, now) {
  if (S.opens.reduce((a, b) => a + b, 0) >= NWORKERS) return -1;
  let t = null;
  for (const c of S.tiles.values()) if (!c.busy && PENDING[c.state] && c.retryAt <= now && (!t || c.dist < t.dist)) t = c;
  if (!t) return -1;
  const cost = isRemote(t.source) ? RATE.openCost : 0;
  if (cost) {
    // tant que rien n'est affiché, les ouvertures suivantes laissent un jeton pour le premier lot de la première dalle
    const started = S.nodes.size > 0 || S.opens.some((c) => c > 0);
    const lack = S.loadedCount === 0 && S.batches.size === 0 && started ? cost + RATE.batchCost - bucket.level(now) : 0;
    if (lack > 0) return bucket.blockedFor(now) || Math.ceil((lack / RATE.perSec) * 1000);
    const wait = bucket.take(cost, now);
    if (wait) return wait;
  }
  let wi = 0;
  for (let i = 1; i < NWORKERS; i++) if (S.opens[i] * 2 + (S.busy[i] != null) < S.opens[wi] * 2 + (S.busy[wi] != null)) wi = i;
  t.busy = true; t.paid = cost; t.wi = wi; t.tOpen = now; S.opens[wi]++;
  if (t.state !== 'failed') t.state = 'opening';
  S.pool[wi].postMessage({ type: 'open', tileId: t.id, source: t.source });
  hooks.tilesChanged();
  return 0;
}

// Échec réel d'une ouverture : nouvel essai sans limite, de plus en plus espacé ; après 3 échecs la dalle ne retient plus la fin du chargement
function tileFailed(S, t, message, now) {
  t.busy = false; S.opens[t.wi]--;
  t.tries++;
  const wait = TILE_RETRY_MS[Math.min(t.tries, TILE_RETRY_MS.length) - 1];
  t.retryAt = now + wait;
  t.state = t.tries >= TILE_FAILED_AFTER ? 'failed' : 'retry';
  if (!S.pauseShown) status(`Dalle ${t.id} indisponible (${message}) : nouvel essai dans ${wait / 1000} s…`);
}

// ---------- Pause commune (serveur saturé) ----------
function pause(S, ms, now) {
  bucket.penalty(ms, now);
  S.pausedUntil = Math.max(S.pausedUntil, now + ms); S.pauseShown = true;
  const txt = pauseLine(ms);
  status(txt);
  if ($('loadpop-info')) $('loadpop-info').textContent = txt;
  schedulePlan(ms);
}

// ---------- Lots ----------
function sendBatch(S, wi, run, now) {
  const t = S.tiles.get(run.tile), b = { id: ++batchSeq, wi, nodes: new Set(run.nodes), tLast: now, landed: 0 };
  S.batches.set(b.id, b); S.busy[wi] = b.id; S.inflightBytes += run.bytes;
  for (const n of run.nodes) n.batch = b;
  S.pool[wi].postMessage({ type: 'load', batch: b.id, tileId: t.id, source: t.source, copc: t.copc, origin: S.origin, nodes: run.nodes.map((n) => ({ id: n.id, node: n.node })) });
}
function leaveBatch(S, n) { // le nœud ne fait plus partie d'un lot en vol
  const b = n.batch; n.batch = null;
  if (b && b.nodes.delete(n)) S.inflightBytes -= n.node.pointDataLength;
  return b;
}
function dropBatch(S, b, now) { // lot abandonné (muet ou worker en erreur) : annulé côté worker, ses nœuds restants seront redemandés
  S.pool[b.wi].postMessage({ type: 'cancel', batch: b.id });
  S.batches.delete(b.id); S.net.nodes += b.landed;
  if (S.busy[b.wi] === b.id) S.busy[b.wi] = null;
  for (const n of [...b.nodes]) { leaveBatch(S, n); failNode(S, n, now); }
}
function settleCost(paid, requests) { // ajuste le seau au nombre de requêtes réellement faites (0 si tout venait du cache)
  if (!paid || !Number.isFinite(requests)) return;
  if (requests < paid) bucket.refund(paid - requests); else if (requests > paid) bucket.spend(requests - paid);
}

function onWorkerMessage(S, wi, m) {
  if (state.session !== S) return;
  const now = performance.now();
  if (m.type === 'opened') {
    const t = S.tiles.get(m.tileId);
    if (!t || !(t.busy || PENDING[t.state])) return; // réponse en double ; une réponse tardive (après le garde-fou) reste bonne à prendre
    const hadFailed = t.tries > 0;
    if (t.busy) { t.busy = false; S.opens[t.wi]--; settleCost(t.paid, m.requests ?? (m.fromCache ? 0 : t.paid)); }
    S.net.requests += m.requests || 0;
    t.state = m.fromCache ? 'cache' : 'ready'; t.points = m.header.pointCount; t.extra = m.header.extra || {};
    t.copc = m.copc ?? null; t.tries = 0; t.retryAt = 0; // copc est joint à chaque lot : les autres workers n'ont pas à rouvrir la dalle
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
      if (!node.pointCount || !(node.pointDataLength > 0)) continue;
      const [d, x, y, z] = key.split('-').map(Number);
      const sz = size0 / 2 ** d, id = m.tileId + '/' + key;
      const n = {
        id, tile: m.tileId, key, node, d, x, y, z, s: sz, n: node.pointCount,
        cx: cube[0] + (x + 0.5) * sz - ox, cy: cube[1] + (y + 0.5) * sz - oy, cz: cube[2] + (z + 0.5) * sz - oz,
        status: 'idle', fails: 0, retryAt: 0, batch: null, kids: 0, chunk: null, px: 0, vis: true, parent: null,
      };
      S.nodes.set(id, n); local.set(key, n);
    }
    for (const n of local.values()) n.parent = local.get(`${n.d - 1}-${n.x >> 1}-${n.y >> 1}-${n.z >> 1}`) || null;
    recount(S);
    if (hadFailed && S.failed.length === 0) statusLine(S); // efface le message d'échec devenu faux
    hooks.tilesChanged();
    schedulePlan(0);
  } else if (m.type === 'chunk') {
    const n = S.nodes.get(m.id);
    if (!n || n.status !== 'loading' || !n.batch) return; // lot annulé ou déjà relancé par le garde-fou
    const b = leaveBatch(S, n); b.tLast = now; b.landed++;
    landNode(S, n, m.chunk); // remet aussi fails à 0
    scheduleRebuild();
    schedulePlan(30);
  } else if (m.type === 'error') {
    const n = S.nodes.get(m.id);
    if (!n || n.status !== 'loading' || !n.batch) return;
    leaveBatch(S, n).tLast = now;
    if (m.throttled) { releaseNode(S, n); if (!bucket.blockedFor(now)) pause(S, RATE.pauseMs, now); } // serveur saturé : ce n'est pas un échec du nœud
    else failNode(S, n, now); // redemandé après 2, 5, 15 puis 30 s
    schedulePlan(500);
  } else if (m.type === 'done') {
    S.net.requests += m.requests || 0; S.net.bytes += m.bytes || 0; S.net.cached += m.cached || 0; S.net.batches++;
    const b = S.batches.get(m.batch);
    if (!b) return; // lot déjà abandonné par le garde-fou
    S.batches.delete(b.id); S.net.nodes += b.landed;
    if (S.busy[b.wi] === b.id) S.busy[b.wi] = null;
    for (const n of [...b.nodes]) { leaveBatch(S, n); failNode(S, n, now); } // nœud resté sans réponse : ne devrait pas arriver
    settleCost(RATE.batchCost, m.requests ?? RATE.batchCost);
    schedulePlan(0);
  } else if (m.type === 'throttled') {
    S.net.throttled++;
    pause(S, Math.max(RATE.pauseMs, +m.waitMs || 0), now);
  } else if (m.type === 'fatal') {
    const t = S.tiles.get(m.tileId);
    if (!t || !t.busy) return;
    S.net.requests += m.requests || 0; // les jetons de l'ouverture restent dépensés : les requêtes sont parties
    if (m.throttled) {
      t.busy = false; S.opens[t.wi]--; // serveur saturé : la dalle repart dès la fin de la pause, sans échec compté
      if (!bucket.blockedFor(now)) pause(S, RATE.pauseMs, now);
      t.retryAt = now + bucket.blockedFor(now);
      if (t.state === 'opening') t.state = 'queued';
    } else tileFailed(S, t, m.message, now);
    recount(S);
    hooks.tilesChanged();
    schedulePlan(0);
  }
}

// Un seul minuteur : la demande la plus proche l'emporte (un bloc reçu ne doit pas attendre le réveil du garde-fou)
export function schedulePlan(ms = 150) {
  const S = state.session;
  if (!S) return;
  const at = performance.now() + ms;
  if (S.planTimer && S.planAt <= at + 1) return;
  clearTimeout(S.planTimer);
  S.planAt = at;
  S.planTimer = setTimeout(() => { S.planTimer = 0; S.planAt = Infinity; if (state.session === S) plan(S); }, ms);
}
function scheduleRebuild() {
  const S = state.session;
  if (!S || S.rebuildTimer) return;
  // le tout premier bloc est affiché sans attendre ; ensuite les blocs sont regroupés par tranches de 400 ms
  S.rebuildTimer = setTimeout(() => { S.rebuildTimer = 0; if (state.session === S) doRebuild(S); }, S.merged ? 400 : 0);
}

function plan(S) {
  const now = performance.now();
  // Garde-fou : un lot muet depuis trop longtemps est annulé (pas de téléchargement en double), puis ses nœuds sont redemandés
  for (const b of [...S.batches.values()]) {
    if (now - b.tLast >= WATCHDOG_MS) dropBatch(S, b, now);
  }
  // Même garde-fou pour une ouverture restée sans réponse : sans lui la dalle resterait « en ouverture » et la vue ne se terminerait jamais
  let late = false;
  for (const t of S.tiles.values()) if (t.busy && now - t.tOpen >= OPEN_WATCHDOG_MS) { tileFailed(S, t, 'aucune réponse', now); late = true; }
  if (late) { recount(S); hooks.tilesChanged(); }
  if (S.pauseShown && now >= S.pausedUntil) { S.pauseShown = false; statusLine(S); }

  // Ouvertures et lots puisent dans le même seau : à tour de rôle, sauf le tout premier lot qui passe devant (premier affichage)
  const firstShow = S.loadedCount === 0 && S.batches.size === 0 && S.nodes.size > 0;
  let openWait = -1;
  if (S.turn === 'open' && !firstShow) { openWait = tryOpen(S, now); if (openWait === 0) S.turn = 'batch'; }
  const res = S.origin && S.nodes.size ? planNodes(S, now, openWait > 0) : null;
  if (res?.sent) S.turn = 'open';
  if (!(openWait > 0)) while ((openWait = tryOpen(S, now)) === 0) S.turn = 'batch'; // les jetons restants servent aux ouvertures

  // Prochain réveil : jeton disponible, fin de pause, nouvel essai d'un nœud ou d'une dalle, garde-fou
  let wake = Infinity;
  if (openWait > 0) wake = openWait;
  if (res?.tokenWait && res.held) wake = Math.min(wake, res.tokenWait); // seulement si des nœuds attendent vraiment un jeton
  if (res && res.nextRetry < Infinity) wake = Math.min(wake, res.nextRetry - now);
  for (const t of S.tiles.values()) if (!t.busy && PENDING[t.state] && t.retryAt > now) wake = Math.min(wake, t.retryAt - now);
  if (S.batches.size || S.opens.some((c) => c > 0)) wake = Math.min(wake, 5000); // laisse les garde-fous s'exécuter
  if (wake < Infinity) schedulePlan(Math.max(wake, 20) + 5);

  const idle = S.inflight === 0 && S.batches.size === 0 && S.opening === 0 && (!res || (res.sent === 0 && res.held === 0 && S.backlog === 0));
  if (!idle) return;
  // Plus rien à faire : la vue est complète, ou ce qui manque attend un nouvel essai (qui relancera un chargement plus tard)
  $('progress').hidden = true; S.prog = 0;
  if (S.dirty) {
    S.dirty = false;
    clearTimeout(S.rebuildTimer); S.rebuildTimer = 0;
    doRebuild(S);
    const first = S.first; S.first = false;
    hooks.onSettle(first);
  }
  hideLoadingPopup();
  if (res?.waiting && !S.pauseShown) status(`${res.waiting} bloc(s) non reçu(s) : nouvel essai dans ${Math.max(1, Math.ceil((res.nextRetry - now) / 1000))} s…`);
}

// Choix des nœuds (planStep), regroupement en plages contiguës et envoi d'un lot par worker libre
function planNodes(S, now, holdBatches) {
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

  // Un jeton par lot possible, pris AVANT de choisir : sans jeton ni worker libre, planStep ne demande rien (il décharge seulement)
  const free = [];
  S.busy.forEach((b, i) => { if (b == null) free.push(i); });
  free.sort((a, b) => S.opens[a] - S.opens[b]);
  let tokens = 0, tokenWait = 0;
  if (!holdBatches && S.inflightBytes < MAX_INFLIGHT_BYTES) {
    for (let i = 0; i < free.length; i++) { const w = bucket.take(RATE.batchCost, now); if (w) { tokenWait = w; break; } tokens++; }
  }

  const asked = [];
  const res = planStep(S, { project, minPx, budget, maxInflight: tokens > 0 ? Infinity : 0, now }, { dispatch: (n) => asked.push(n) });

  // Les lots les plus grands à l'écran partent d'abord ; le reste redevient « à demander » et sera rejugé au prochain pas
  let sent = 0, sentNodes = 0;
  for (const run of groupRuns(asked, { maxBytes: MAX_RUN_BYTES })) {
    if (sent >= tokens || (S.inflightBytes >= MAX_INFLIGHT_BYTES && S.batches.size)) continue;
    sendBatch(S, free[sent++], run, now); sentNodes += run.nodes.length;
  }
  let backPts = 0; // points des nœuds choisis mais pas encore envoyés : ils restent à demander
  for (const n of asked) if (!n.batch) { backPts += n.n; releaseNode(S, n); }
  if (tokens > sent) bucket.refund(tokens - sent);
  S.backlog = asked.length - sentNodes;

  if (res.evicted) scheduleRebuild();
  if (Math.abs(res.visPts - S.visPts) > 0.1 * Math.max(S.visPts, 1)) { S.visPts = res.visPts; hooks.refresh(); } // taille automatique des points
  // Avancement rapporté à ce que la vue demande vraiment (souvent moins que le budget), sans jamais reculer
  S.prog = progressOf({ loaded: S.loadedPts, inflight: S.inflightPts, demand: res.demandPts + backPts, budget, total: S.total }, S.prog);
  setProgress(S.prog, S.loadedPts + S.inflightPts);
  return { ...res, sent, tokenWait };
}

function statusLine(S) {
  if (S.pauseShown) return; // le message « serveur saturé » reste visible pendant la pause
  if (!S.merged) { status(`Ouverture ${S.label}…`); return; }
  const name = S.tiles.size > 1 ? `${S.tiles.size} dalles` : S.label;
  status(`${name} — ${(S.loadedPts / 1e6).toFixed(2)} M points affichés sur ${(S.total / 1e6).toFixed(1)} M · ${S.loadedCount} nœuds${S.failed.length ? ` · ${S.failed.length} dalle(s) indisponible(s)` : ''}`);
}

function doRebuild(S) {
  const loaded = [];
  for (const n of S.nodes.values()) if (n.chunk) loaded.push(n);
  if (!loaded.length) return;
  S.merged = mergeIncremental(S.merged, loaded); // ajoute seulement les nouveaux blocs tant que rien n'est déchargé
  const store = (state.store = toStore(S.merged, S.zMin, S.zMax));
  store.origin = S.origin; store.radius = S.radius;
  applyOutliers(store, adv.outliers);
  statusLine(S);
  hooks.fit(store);
  hooks.render();
}

export { dropNode };
