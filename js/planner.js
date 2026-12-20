// Sélection des nœuds d'octree à charger / décharger. Logique pure (aucun accès au DOM ni au réseau) : testable seule.
//
// S    : { nodes: Map, loadedPts, loadedCount, inflight, inflightPts, dirty }
// node : { id, d, n, status: 'idle'|'loading'|'loaded', fails, kids, parent, px, vis, chunk }
// ctx  : { project(node) → { px, vis }, minPx, budget, maxInflight }
// cb   : { dispatch(node) } — l'appelant envoie réellement la requête

export function dropNode(S, n) { // décharge un nœud
  n.chunk = null; n.status = 'idle';
  S.loadedPts -= n.n; S.loadedCount--; S.dirty = true;
  if (n.parent) n.parent.kids--;
}

export function planStep(S, ctx, cb) {
  const { project, minPx, budget, maxInflight } = ctx;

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

  const wanted = frontier.filter((n) => n.status === 'idle' && n.fails < 3 && (n.d === 0 || (n.vis && n.px >= minPx)));
  wanted.sort((a, b) => b.px - a.px);

  let dispatched = 0;
  for (const n of wanted) {
    if (S.inflight >= maxInflight) break;
    const room = budget - S.loadedPts - S.inflightPts;
    // un nœud nettement plus grand à l'écran prend la place d'un nœud plus fin
    if (n.n > room && !evict(n.n - room, false, n.px * 0.6)) continue;
    n.status = 'loading'; S.inflight++; S.inflightPts += n.n;
    cb.dispatch(n);
    dispatched++;
  }

  let visPts = 0;
  for (const n of frontier) if (n.status === 'loaded' && n.vis) visPts += n.n;
  return { dispatched, evicted, visPts };
}
