// Montée des eaux pas à pas : sources (crue, mer, cuvettes), hauteur et volume d'eau, bâtiments touchés, courbe niveau → surface. Logique pure.
import { floodMask } from './zones.js';
import { pointInRing, ringBox } from './geom.js';

// Niveau suivant (dir = +1) ou précédent (−1) sur la grille des multiples du pas, borné à [lo, hi] ; calcul en centimètres pour éviter les dérives
export function stepLevel(v, step, dir, lo, hi) {
  const c = Math.round(v * 100), st = Math.max(1, Math.round(step * 100));
  const n = dir > 0 ? (Math.floor(c / st) + 1) * st : (Math.ceil(c / st) - 1) * st;
  return Math.min(hi, Math.max(lo, n / 100));
}

// Cellules de sol au bord de la scène : celles qui touchent le vide extérieur (bord de grille ou cellules sans sol reliées au bord).
// Un trou intérieur (grand plan d'eau sans point « sol ») n'est pas un bord.
export function edgeSeeds(g) {
  const { W, z } = g, n = W * W, seen = new Uint8Array(n), queue = [], seeds = [];
  const visit = (k) => { if (seen[k]) return; seen[k] = 1; if (Number.isNaN(z[k])) queue.push(k); else seeds.push(k); };
  for (let i = 0; i < W; i++) { visit(i); visit(n - W + i); visit(i * W); visit(i * W + W - 1); }
  for (let h = 0; h < queue.length; h++) {
    const k = queue[h], x = k % W;
    if (x > 0) visit(k - 1);
    if (x < W - 1) visit(k + 1);
    if (k >= W) visit(k - W);
    if (k < n - W) visit(k + W);
  }
  return seeds;
}

// Eau propagée (4 voisins) depuis des cellules d'origine, sans repli sur le point bas : aucune origine sous le niveau → rien n'est inondé
export function spreadMask(g, level, seeds) {
  const { W, z } = g, n = z.length, mask = new Uint8Array(n), queue = [];
  const take = (k) => { if (!mask[k] && z[k] <= level) { mask[k] = 1; queue.push(k); } };
  for (const k of seeds) take(k);
  for (let h = 0; h < queue.length; h++) {
    const k = queue[h], x = k % W;
    if (x > 0) take(k - 1);
    if (x < W - 1) take(k + 1);
    if (k >= W) take(k - W);
    if (k < n - W) take(k + W);
  }
  return { mask, count: queue.length };
}

// Tout ce qui est sous le niveau, sans condition de connexité (cuvettes isolées comprises)
export function lowMask(g, level) {
  const z = g.z, mask = new Uint8Array(z.length);
  let count = 0;
  for (let k = 0; k < z.length; k++) if (z[k] <= level) { mask[k] = 1; count++; }
  return { mask, count };
}

// Masque d'inondation selon la source : 'water' (plans d'eau, à défaut point bas : floodMask), 'sea' (relié au bord : seeds = edgeSeeds), 'all' (cuvettes comprises)
export const floodAt = (g, level, mode = 'water', seeds = []) => (mode === 'all' ? lowMask(g, level) : mode === 'sea' ? spreadMask(g, level, seeds) : floodMask(g, level, seeds));

// Cellules de la grille réellement couvertes par les dalles : 1 si le centre de la cellule tombe dans une des emprises [x0, y0, x1, y1] (coordonnées relatives).
// buildGround comble les trous par voisinage et prolonge ainsi le sol hors des dalles (jusqu'à 6 cellules) : ces cellules inventées ne doivent pas être inondées.
export function validCells(g, boxes) {
  const { cell, N, W } = g, valid = new Uint8Array(W * W), lim = (v) => Math.min(W, Math.max(0, Math.ceil(v / cell + N - 0.5)));
  for (const [x0, y0, x1, y1] of boxes) {
    const a = lim(x0), b = lim(x1);
    for (let cy = lim(y0); cy < lim(y1); cy++) valid.fill(1, cy * W + a, cy * W + Math.max(a, b));
  }
  return valid;
}

// Copie de la grille où les cellules hors emprise deviennent du vide (NaN) : ni comptées, ni traversées par l'eau, et le « bord de la scène » est celui des dalles
export function clipGround(g, valid) {
  const z = g.z.slice();
  for (let k = 0; k < z.length; k++) if (!valid[k]) z[k] = NaN;
  return { ...g, z };
}

// Surface, volume approximatif (somme des hauteurs d'eau × aire de cellule) et hauteur d'eau maximale d'un masque
export function waterStats(g, mask, level) {
  const z = g.z, a = g.cell * g.cell;
  let count = 0, sum = 0, maxDepth = 0;
  for (let k = 0; k < mask.length; k++) if (mask[k]) { const d = level - z[k]; count++; sum += d; if (d > maxDepth) maxDepth = d; }
  return { count, area: count * a, volume: sum * a, maxDepth };
}

// Cellules de la grille du sol couvertes par une emprise (centre de cellule dans l'anneau, coordonnées relatives).
// Une emprise plus petite qu'une cellule garde celle de son centre ; hors grille : aucune.
export function ringCells(g, ring) {
  const { cell, N, W } = g, [x0, y0, x1, y1] = ringBox(ring), out = [];
  for (let cy = Math.max(0, Math.floor(y0 / cell) + N); cy <= Math.min(W - 1, Math.floor(y1 / cell) + N); cy++) {
    for (let cx = Math.max(0, Math.floor(x0 / cell) + N); cx <= Math.min(W - 1, Math.floor(x1 / cell) + N); cx++) {
      if (pointInRing((cx - N + 0.5) * cell, (cy - N + 0.5) * cell, ring)) out.push(cy * W + cx);
    }
  }
  if (!out.length) {
    const cx = Math.floor((x0 + x1) / 2 / cell) + N, cy = Math.floor((y0 + y1) / 2 / cell) + N;
    if (cx >= 0 && cy >= 0 && cx < W && cy < W) out.push(cy * W + cx);
  }
  return Int32Array.from(out);
}

// Cellules de la grille du sol qui contiennent les points d'indices idx (bâtiment détecté dans le nuage)
export function pointCells(g, pos, idx) {
  const seen = new Set();
  for (const i of idx) {
    const cx = Math.floor(pos[3 * i] / g.cell) + g.N, cy = Math.floor(pos[3 * i + 1] / g.cell) + g.N;
    if (cx >= 0 && cy >= 0 && cx < g.W && cy < g.W) seen.add(cy * g.W + cx);
  }
  return Int32Array.from(seen);
}

// Bâtiments dont l'emprise (blds[i].cells) est atteinte par l'eau : [{ i, depth (hauteur d'eau maximale au pied), wet (cellules mouillées) }], les plus touchés d'abord
export function touchedBuildings(g, mask, level, blds) {
  const out = [];
  for (let i = 0; i < blds.length; i++) {
    let depth = 0, wet = 0;
    for (const k of blds[i].cells) if (mask[k]) { wet++; const d = level - g.z[k]; if (d > depth) depth = d; }
    if (wet) out.push({ i, depth, wet });
  }
  return out.sort((a, b) => b.depth - a.depth || b.wet - a.wet);
}

// n + 1 niveaux régulièrement espacés de lo à hi (un seul si la plage est vide)
export const seriesLevels = (lo, hi, n = 20) => (hi > lo && n > 0 ? Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n) : [lo]);

// Un point de la courbe : surface, volume et nombre de bâtiments touchés à ce niveau
export function seriesPoint(g, level, mode, seeds, blds) {
  const { mask } = floodAt(g, level, mode, seeds), st = waterStats(g, mask, level);
  return { level, area: st.area, volume: st.volume, touched: blds ? touchedBuildings(g, mask, level, blds).length : 0 };
}

// Courbe niveau → surface inondée et bâtiments touchés, de lo à hi (l'interface calcule les mêmes points un par un, en différé)
export const floodSeries = (g, lo, hi, n = 20, mode = 'water', seeds = [], blds = null) => seriesLevels(lo, hi, n).map((l) => seriesPoint(g, l, mode, seeds, blds));

// Graphique SVG de la courbe : surface (couleur courante) et bâtiments touchés (orange), chacune rapportée à son maximum ; repère vertical au niveau `cur`.
// lab : textes déjà mis en forme { lo, hi, area, touched } ; span : [niveau gauche, niveau droit] quand la série n'est pas encore complète.
export function seriesSvg(pts, cur, lab = {}, span = null, w = 300, h = 110) {
  if (pts.length < 2) return '';
  const l0 = span ? span[0] : pts[0].level, l1 = span ? span[1] : pts[pts.length - 1].level, top = 14, bot = h - 14;
  const aMax = Math.max(1e-9, ...pts.map((p) => p.area)), bMax = Math.max(1, ...pts.map((p) => p.touched));
  const x = (l) => (4 + ((l - l0) / (l1 - l0 || 1)) * (w - 8)).toFixed(1), y = (v, m) => (bot - (v / m) * (bot - top)).toFixed(1);
  const line = (key, m) => pts.map((p) => `${x(p.level)},${y(p[key], m)}`).join(' ');
  const t = (tx, ty, anchor, s, fill = 'var(--muted,#888)') => (s ? `<text x="${tx}" y="${ty}" text-anchor="${anchor}" font-size="10" style="fill:${fill}">${s}</text>` : '');
  const mark = cur >= l0 && cur <= l1 ? `<line class="fc-cur" x1="${x(cur)}" x2="${x(cur)}" y1="${top - 4}" y2="${bot}" style="stroke:var(--text,#fff)" stroke-width="1" stroke-dasharray="3 2"/>` : '';
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Surface inondée et bâtiments touchés selon le niveau">` +
    `<polygon points="${x(pts[0].level)},${bot} ${line('area', aMax)} ${x(pts[pts.length - 1].level)},${bot}" fill="currentColor" opacity=".2"/>` +
    `<polyline points="${line('area', aMax)}" fill="none" stroke="currentColor" stroke-width="2"/>` +
    `<polyline points="${line('touched', bMax)}" fill="none" stroke="#ff7a3c" stroke-width="1.5" stroke-dasharray="4 2"/>` +
    `<line x1="4" x2="${w - 4}" y1="${bot}" y2="${bot}" style="stroke:var(--muted,#888)" opacity=".5"/>${mark}` +
    t(4, 10, 'start', lab.area) + t(w - 4, 10, 'end', lab.touched, '#ff7a3c') + t(4, h - 3, 'start', lab.lo) + t(w - 4, h - 3, 'end', lab.hi) + '</svg>';
}
