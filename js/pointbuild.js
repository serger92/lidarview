// Construction des tampons de points affichés (positions, couleurs, index) — avec ajout incrémental.
// Logique pure : tant que le nuage n'a fait que grandir (mêmes tableaux, mêmes filtres), seuls les nouveaux points sont traités.

export function newBuffers(cap = 16) {
  return { cap, m: 0, pos: new Float32Array(cap * 3), col: new Uint8Array(cap * 4), idx: new Uint32Array(cap), src: null, from: 0, sig: '' };
}

function grow(b, need) {
  if (need <= b.cap) return b;
  const cap = Math.ceil(need * 1.5), g = { ...b, cap, pos: new Float32Array(cap * 3), col: new Uint8Array(cap * 4), idx: new Uint32Array(cap) };
  g.pos.set(b.pos.subarray(0, b.m * 3)); g.col.set(b.col.subarray(0, b.m * 4)); g.idx.set(b.idx.subarray(0, b.m));
  return g;
}

// Traite les points [from, s.n) : `mask[i]` = 1 si affiché ; `colorize(i, out, j)` écrit 3 octets (RVB) dans out à partir de j
export function appendVisible(b, s, mask, colorize) {
  let add = 0;
  for (let i = b.from; i < s.n; i++) add += mask[i];
  b = grow(b, b.m + add);
  let m = b.m;
  for (let i = b.from; i < s.n; i++) {
    if (!mask[i]) continue;
    b.pos[3 * m] = s.pos[3 * i]; b.pos[3 * m + 1] = s.pos[3 * i + 1]; b.pos[3 * m + 2] = s.pos[3 * i + 2];
    colorize(i, b.col, 4 * m);
    b.col[4 * m + 3] = 255;
    b.idx[m++] = i;
  }
  b.m = m; b.from = s.n; b.src = s.pos;
  return b;
}

// Peut-on prolonger les tampons existants plutôt que tout reconstruire ?
export const canAppend = (b, s, sig) => !!b && b.src === s.pos && b.sig === sig && s.n >= b.from;
