// Regroupement des nœuds demandés en plages d'octets contiguës : une seule requête Range par plage.
// Logique pure (aucun accès au DOM ni au réseau) : testable seule.
//
// Le serveur de l'IGN limite le NOMBRE de requêtes, pas le débit, et les nœuds d'une dalle se suivent dans le fichier :
// demander d'un coup une fratrie entière coûte une requête au lieu de quatre à huit.
//
// nodes : [{ id, tile, px?, node: { pointDataOffset, pointDataLength, pointCount } }]
// renvoie [{ tile, nodes (triés par position dans le fichier), start, end, bytes, px (le plus grand du lot) }], lot le plus utile d'abord

export const MAX_RUN_BYTES = 4 * 1024 * 1024;
const MAX_NODE_BYTES = 32 << 20; // aucun nœud COPC réel n'approche cette taille

export function groupRuns(nodes, { maxBytes = MAX_RUN_BYTES } = {}) {
  const byTile = new Map();
  for (const n of nodes) {
    if (!n?.node || !(n.node.pointDataLength > 0) || n.node.pointDataLength > MAX_NODE_BYTES) continue; // nœud vide, ou démesuré (hiérarchie corrompue) : rien à télécharger
    if (!byTile.has(n.tile)) byTile.set(n.tile, []);
    byTile.get(n.tile).push(n);
  }
  const runs = [];
  for (const [tile, list] of byTile) {
    list.sort((a, b) => a.node.pointDataOffset - b.node.pointDataOffset);
    let run = null;
    for (const n of list) {
      const off = n.node.pointDataOffset, len = n.node.pointDataLength;
      // un nœud plus gros que le plafond forme un lot à lui seul ; un trou ou un recouvrement, même d'un octet, coupe la plage
      if (!run || off !== run.end || run.bytes + len > maxBytes) runs.push((run = { tile, nodes: [], start: off, end: off, bytes: 0, px: 0 }));
      run.nodes.push(n); run.end = off + len; run.bytes += len;
      if (n.px > run.px) run.px = n.px;
    }
  }
  return runs.sort((a, b) => (b.px - a.px) || (a.start - b.start));
}
