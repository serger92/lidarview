// Préchauffage du cache : ouvre en arrière-plan (un worker, une dalle à la fois) les dalles survolées ou sélectionnées,
// pour que leur en-tête et leur hiérarchie soient déjà dans IndexedDB quand on clique « Charger ».
// Il puise dans le même seau à jetons que le chargement (ratelimit.js) et lui laisse toujours une réserve : le serveur de l'IGN
// compte les requêtes sans distinguer leur origine, et un refus (429) bloque tout le monde pendant 5 s.
import { ignBucket as bucket, RATE } from './ratelimit.js';

const MAX_PER_PAGE = 40; // on ménage le serveur IGN (limitation de débit)
const done = new Set(), queue = [];
let worker = null, busy = false, timer = 0, current = null;

function pump() {
  if (busy || timer || !queue.length) return;
  const now = performance.now();
  // le préchauffage ne part que si le chargement garde de quoi démarrer aussitôt
  const lack = RATE.openCost + RATE.prewarmKeep - bucket.level(now);
  const wait = lack > 0 ? bucket.blockedFor(now) || Math.ceil((lack / RATE.perSec) * 1000) : bucket.take(RATE.openCost, now);
  if (wait) { timer = setTimeout(() => { timer = 0; pump(); }, wait + 5); return; }
  current = queue.shift();
  busy = true;
  worker.postMessage({ type: 'open', tileId: 'pre:' + current.id, source: current.source });
}

function onMessage({ data }) {
  const now = performance.now();
  if (data.type === 'throttled') { bucket.penalty(Math.max(RATE.pauseMs, +data.waitMs || 0), now); return; } // pause commune avec le chargement
  if (data.type !== 'opened' && data.type !== 'fatal') return;
  const t = current; current = null; busy = false;
  if (data.type === 'opened') { // jetons rendus si l'ouverture venait du cache, débités si elle a coûté plus que prévu
    const req = data.requests ?? (data.fromCache ? 0 : RATE.openCost);
    if (req < RATE.openCost) bucket.refund(RATE.openCost - req); else if (req > RATE.openCost) bucket.spend(req - RATE.openCost);
  } else if (data.throttled && t && !t.again) { // refusée par le serveur : une seule nouvelle tentative, après la pause
    if (!bucket.blockedFor(now)) bucket.penalty(RATE.pauseMs, now);
    t.again = true; queue.push(t);
  }
  pump();
}

export function prewarm(tile) {
  if (!tile?.source || done.has(tile.id) || done.size >= MAX_PER_PAGE) return;
  done.add(tile.id);
  queue.push({ id: tile.id, source: tile.source });
  if (!worker) {
    worker = new Worker(new URL('../worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = onMessage;
    worker.onerror = () => { busy = false; current = null; };
  }
  pump();
}
