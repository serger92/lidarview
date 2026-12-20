// Fusion incrémentale des blocs de points : tant qu'aucun nœud n'est déchargé, les nouveaux blocs sont ajoutés à la suite
// dans des tableaux à capacité extensible (pas de recopie complète). Un nœud déchargé impose une reconstruction compacte.
// Logique pure : `nodes` = [{ id, chunk: { n, pos, cls, rgb, inten, maxInten, hasRgb } }].

function alloc(cap) {
  return { cap, pos: new Float32Array(cap * 3), cls: new Uint8Array(cap), rgb: new Uint8Array(cap * 3), inten: new Uint16Array(cap), ret: new Uint8Array(cap), ang: new Int8Array(cap) };
}

function append(m, c) {
  m.pos.set(c.pos, m.n * 3); m.cls.set(c.cls, m.n); m.rgb.set(c.rgb, m.n * 3); m.inten.set(c.inten, m.n);
  if (c.ret) m.ret.set(c.ret, m.n); // (les blocs sans retours ni angle, comme ceux des tests, laissent 0)
  if (c.ang) m.ang.set(c.ang, m.n);
  m.n += c.n;
  m.maxInten = Math.max(m.maxInten, c.maxInten);
  m.hasRgb ||= c.hasRgb;
}

export function mergeIncremental(prev, nodes) {
  const present = new Set(nodes.map((n) => n.id));
  const removed = prev && prev.order.some((n) => !present.has(n.id));
  if (prev && !removed) {
    const fresh = nodes.filter((n) => !prev.ids.has(n.id));
    if (!fresh.length) return prev;
    const need = prev.n + fresh.reduce((s, n) => s + n.chunk.n, 0);
    let m = prev;
    if (need > prev.cap) { // capacité dépassée : on agrandit (×1.5) en recopiant seulement les points déjà fusionnés
      m = { ...alloc(Math.ceil(need * 1.5)), n: prev.n, maxInten: prev.maxInten, hasRgb: prev.hasRgb, ids: prev.ids, order: prev.order };
      m.pos.set(prev.pos.subarray(0, prev.n * 3)); m.cls.set(prev.cls.subarray(0, prev.n));
      m.rgb.set(prev.rgb.subarray(0, prev.n * 3)); m.inten.set(prev.inten.subarray(0, prev.n));
      m.ret.set(prev.ret.subarray(0, prev.n)); m.ang.set(prev.ang.subarray(0, prev.n));
    }
    m = { ...m, ids: new Set(m.ids), order: [...m.order] };
    for (const n of fresh) { append(m, n.chunk); m.ids.add(n.id); m.order.push(n); }
    return m;
  }
  const total = nodes.reduce((s, n) => s + n.chunk.n, 0);
  const m = { ...alloc(Math.max(16, Math.ceil(total * 1.25))), n: 0, maxInten: 1, hasRgb: false, ids: new Set(), order: [] };
  for (const n of nodes) { append(m, n.chunk); m.ids.add(n.id); m.order.push(n); }
  return m;
}

// Vue « nuage » exposée au reste de l'application : mêmes tableaux (plus longs que n), n points valides
export const toStore = (m, zMin, zMax) => ({ n: m.n, pos: m.pos, cls: m.cls, rgb: m.rgb, inten: m.inten, ret: m.ret, ang: m.ang, maxInten: m.maxInten, zMin, zMax, hasRgb: m.hasRgb });
