// Sélection des nœuds d'octree à charger / décharger. Logique pure (aucun accès au DOM ni au réseau) : testable seule.
//
// S    : { nodes: Map, loadedPts, loadedCount, inflight, inflightPts, dirty }
// node : { id, d, n, status: 'idle'|'loading'|'loaded', fails, retryAt?, kids, parent, px, vis, chunk }
// ctx  : { project(node) → { px, vis }, minPx, budget, maxInflight (défaut : sans limite), now? (ms, pour les reprises) }
// cb   : { dispatch(node) } — l'appelant envoie réellement la requête
// renvoie { dispatched, evicted, visPts, held, waiting, nextRetry, demandPts }
//   held      : nœuds voulus mais non examinés parce que maxInflight est atteint (la vue n'est donc pas complète)
//   waiting   : nœuds voulus en attente d'un nouvel essai après un échec ; nextRetry : la plus proche échéance (Infinity sinon)
//   demandPts : points que la vue demandera encore (estimation : un nœud non projeté vaut la moitié de la taille de son parent)

// Un nœud en échec n'est jamais abandonné : il est redemandé après une attente croissante
export const RETRY_MS = [2000, 5000, 15000, 30000];
export const retryDelay = (fails) => RETRY_MS[Math.min(Math.max(fails, 1), RETRY_MS.length) - 1];

export function releaseNode(S, n) { // annule une demande en cours, sans compter d'échec (lot non envoyé, annulé, serveur saturé)
  if (n.status !== 'loading') return;
  n.status = 'idle'; S.inflight--; S.inflightPts -= n.n;
}
export function failNode(S, n, now) { // échec réel : nouvel essai après 2, 5, 15 puis 30 s
  releaseNode(S, n);
  n.fails = (n.fails || 0) + 1; n.retryAt = now + retryDelay(n.fails);
}
export function landNode(S, n, chunk) { // les points sont arrivés
  if (n.status === 'loading') { S.inflight--; S.inflightPts -= n.n; }
  n.chunk = chunk; n.status = 'loaded'; n.fails = 0; n.retryAt = 0;
  S.loadedPts += n.n; S.loadedCount++; S.dirty = true;
  if (n.parent) n.parent.kids++;
}

export function dropNode(S, n) { // décharge un nœud
  n.chunk = null; n.status = 'idle';
  S.loadedPts -= n.n; S.loadedCount--; S.dirty = true;
  if (n.parent) n.parent.kids--;
}

export function planStep(S, ctx, cb) {
  const { project, minPx, budget, maxInflight = Infinity, now } = ctx;

  // On ne projette que la « frontière » : nœuds chargés et nœuds dont le parent est chargé
  const frontier = [];
  const inFrontier = new Set();
  for (const n of S.nodes.values()) {
    if (n.status === 'loaded' || !n.parent || n.parent.status === 'loaded') { frontier.push(n); inFrontier.add(n); }
  }
  for (const n of frontier) { const r = project(n); n.px = r.px; n.vis = r.vis; }

  let evicted = false;
  // Libère au moins `need` points parmi les feuilles hors écran, trop petites ou bien moins prioritaires que `belowPx` (force : toutes)
  // Tout ou rien (sauf en mode force) : on ne décharge rien si la place demandée ne peut pas être libérée,
  // sinon les nœuds déchargés se rechargent aussitôt et le chargeur boucle.
  const evict = (need, force = false, belowPx = 0) => {
    const c = frontier.filter((n) => n.status === 'loaded' && n.kids === 0 && (force || !n.vis || n.px < minPx * 0.5 || n.px < belowPx));
    c.sort((a, b) => (a.vis - b.vis) || (a.px - b.px));
    const pick = [];
    let freed = 0;
    for (const n of c) { if (freed >= need) break; pick.push(n); freed += n.n; }
    if (freed < need && !force) return false;
    for (const n of pick) { dropNode(S, n); evicted = true; }
    return freed >= need;
  };

  // Budget dépassé (réduit par l'utilisateur) : on décharge d'abord le moins utile, quitte à toucher des nœuds visibles
  for (let guard = 0; S.loadedPts > budget && guard < 20; guard++) {
    const before = S.loadedPts;
    evict(S.loadedPts - budget, true); // les parents d'un nœud déchargé deviennent des feuilles : on repasse
    if (S.loadedPts === before) break;
    for (const n of S.nodes.values()) if (n.status === 'loaded' && n.kids === 0 && !inFrontier.has(n)) { frontier.push(n); inFrontier.add(n); }
  }

  const useful = (n) => n.d === 0 || (n.vis && n.px >= minPx);
  const wanted = [];
  let waiting = 0, nextRetry = Infinity;
  for (const n of frontier) {
    if (n.status !== 'idle' || !useful(n)) continue;
    if (now != null && n.retryAt > now) { waiting++; if (n.retryAt < nextRetry) nextRetry = n.retryAt; continue; } // échec récent : pas avant son échéance
    wanted.push(n);
  }
  wanted.sort((a, b) => b.px - a.px);

  let dispatched = 0, held = 0;
  for (let i = 0; i < wanted.length; i++) {
    const n = wanted[i];
    if (S.inflight >= maxInflight) { held = wanted.length - i; break; }
    const room = budget - S.loadedPts - S.inflightPts;
    // un nœud nettement plus grand à l'écran prend la place d'un nœud plus fin
    if (n.n > room && !evict(n.n - room, false, n.px * 0.6)) continue;
    n.status = 'loading'; S.inflight++; S.inflightPts += n.n;
    cb.dispatch(n);
    dispatched++;
  }

  let visPts = 0;
  for (const n of frontier) if (n.status === 'loaded' && n.vis) visPts += n.n;

  // Ce que la vue demandera encore : les nœuds voulus, et leurs descendants tant qu'ils resteraient assez grands à l'écran
  // (chaque niveau divise la taille par deux). Sert à la barre de progression quand la vue demande moins que le budget.
  const est = new Map(); // nœud non chargé → taille estimée à l'écran, 0 s'il ne sera pas demandé
  const sizeOf = (n) => {
    let v = est.get(n);
    if (v !== undefined) return v;
    if (inFrontier.has(n)) v = useful(n) ? Math.max(n.px, 1e-9) : 0;
    else { const p = n.parent ? sizeOf(n.parent) / 2 : 0; v = p >= minPx ? p : 0; }
    est.set(n, v);
    return v;
  };
  let demandPts = 0;
  for (const n of S.nodes.values()) if (n.status === 'idle' && sizeOf(n) > 0) demandPts += n.n;
  return { dispatched, evicted, visPts, held, waiting, nextRetry, demandPts };
}
