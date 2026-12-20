// Déblai / remblai d'une plateforme horizontale sur la grille du sol. Logique pure (aucune interface).
// Complète polygonVolumes (analysis.js, volumes bruts par rapport à un plan) : emprise pondérée aux bords, hauteurs max, foisonnement, talus, équilibre.
import { pointInRing, ringBox } from './geom.js';

export const SWELL = 1.25, TRUCK = 10; // foisonnement par défaut ; m³ foisonnés par camion (ordre de grandeur)

// Rectangle (nord-sud / est-ouest) défini par deux coins opposés { x, y }
export const rectRing = (a, b) => [[Math.min(a.x, b.x), Math.min(a.y, b.y)], [Math.max(a.x, b.x), Math.min(a.y, b.y)], [Math.max(a.x, b.x), Math.max(a.y, b.y)], [Math.min(a.x, b.x), Math.max(a.y, b.y)]];

// Distance horizontale d'un point au contour d'un anneau
export function distToRing(x, y, ring) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0, d = Math.hypot(x - ax - t * dx, y - ay - t * dy);
    if (d < best) best = d;
  }
  return best;
}

// Vrai si deux côtés non voisins de l'anneau se croisent (tracé en « nœud papillon » : l'aire du lacet n'a alors pas de sens)
function crosses(ring) {
  const n = ring.length, o = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue; // côtés voisins par le bouclage
    const a = ring[i], b = ring[(i + 1) % n], c = ring[j], d = ring[(j + 1) % n];
    if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return true;
  }
  return false;
}

// Emprise de la plateforme sur la grille g : chaque cellule est échantillonnée en sub × sub points, w = part de la cellule dans l'anneau.
// Quand le tracé tient dans la grille et ne se croise pas, les poids sont recalés pour que area + missing soit l'aire exacte du tracé
// (w peut alors dépasser légèrement 1) ; edge repère les cellules à cheval sur le bord, d'après l'échantillonnage brut.
// Renvoie { ring, sub, cells: [{ k, cx, cy, x, y, z, w, edge }], area (avec sol), missing (surface sans sol), zMin, zMax, zMean }.
export function footprint(g, ring, sub = 4) {
  const { cell, N, W } = g, [x0, y0, x1, y1] = ringBox(ring), cells = [], a = cell * cell;
  let area = 0, missing = 0, zMin = Infinity, zMax = -Infinity, zSum = 0;
  if (ring.length >= 3) for (let cy = Math.max(0, Math.floor(y0 / cell) + N); cy <= Math.min(W - 1, Math.floor(y1 / cell) + N); cy++) {
    for (let cx = Math.max(0, Math.floor(x0 / cell) + N); cx <= Math.min(W - 1, Math.floor(x1 / cell) + N); cx++) {
      let n = 0;
      for (let j = 0; j < sub; j++) for (let i = 0; i < sub; i++) if (pointInRing((cx - N + (i + 0.5) / sub) * cell, (cy - N + (j + 0.5) / sub) * cell, ring)) n++;
      if (!n) continue;
      const k = cy * W + cx, z = g.z[k], w = n / (sub * sub);
      cells.push({ k, cx, cy, x: (cx - N + 0.5) * cell, y: (cy - N + 0.5) * cell, z, w, edge: n < sub * sub });
      if (Number.isNaN(z)) { missing += w * a; continue; }
      area += w * a; zSum += z * w * a; if (z < zMin) zMin = z; if (z > zMax) zMax = z;
    }
  }
  if (area + missing > 0 && x0 >= -N * cell && y0 >= -N * cell && x1 <= (W - N) * cell && y1 <= (W - N) * cell && !crosses(ring)) {
    let s = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    const f = Math.abs(s) / 2 / (area + missing); // aire du lacet / aire échantillonnée
    if (f > 0 && Number.isFinite(f)) { for (const c of cells) c.w *= f; area *= f; missing *= f; zSum *= f; } // sol moyen inchangé
  }
  return { ring, sub, cells, area, missing, zMin: area ? zMin : NaN, zMax: area ? zMax : NaN, zMean: area ? zSum / area : NaN };
}

// Talus autour de la plateforme : hors de l'emprise, la surface projetée part du bord à l'altitude cible et descend (remblai) ou monte (déblai)
// avec la pente slope (mètres horizontaux pour 1 m vertical) jusqu'à rejoindre le terrain. Propagation de proche en proche depuis l'emprise :
// une cellule n'est touchée que si elle se rattache à la plateforme par des cellules touchées.
function talus(g, fp, target, slope, data) {
  const { cell, N, W } = g, sub = fp.sub, a = (cell * cell) / (sub * sub), seen = new Uint8Array(W * W), queue = [];
  const out = { cut: 0, fill: 0, area: 0, missing: 0, truncated: false };
  const part = (cx, cy, z, edge) => { // volume de talus dans une cellule ; edge : cellule à cheval sur le bord (ses points intérieurs sont déjà comptés)
    let c = 0, f = 0, n = 0;
    for (let j = 0; j < sub; j++) for (let i = 0; i < sub; i++) {
      const x = (cx - N + (i + 0.5) / sub) * cell, y = (cy - N + (j + 0.5) / sub) * cell;
      if (edge && pointInRing(x, y, fp.ring)) continue;
      const h = distToRing(x, y, fp.ring) / slope;
      if (z < target - h) { f += target - h - z; n++; } else if (z > target + h) { c += z - target - h; n++; }
    }
    if (!n) return false;
    out.cut += c * a; out.fill += f * a; out.area += n * a;
    data.push({ x: (cx - N + 0.5) * cell, y: (cy - N + 0.5) * cell, z, d: (c - f) / n, w: n / (sub * sub), talus: true });
    return true;
  };
  for (const c of fp.cells) { seen[c.k] = 1; queue.push(c.k); if (c.edge && !Number.isNaN(c.z)) part(c.cx, c.cy, c.z, true); }
  for (let q = 0; q < queue.length; q++) {
    const cx = queue[q] % W, cy = (queue[q] - cx) / W;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= W) { out.truncated = true; continue; } // le talus sort de la grille
      const k = ny * W + nx; if (seen[k]) continue;
      seen[k] = 1;
      const z = g.z[k];
      if (Number.isNaN(z)) { out.missing++; continue; }
      if (part(nx, ny, z, false)) queue.push(k);
    }
  }
  return out;
}

// Terrassement de l'emprise fp (footprint) à l'altitude cible target (relative, comme la grille).
// opt : { swell (foisonnement du déblai), slope (talus : mètres horizontaux pour 1 m vertical ; 0 = sans talus), truck (m³ foisonnés par camion), cells (détail par cellule) }.
// Renvoie { area, missing, noData (part de l'emprise sans sol), cut, fill (m³ en place, talus compris), cutArea, fillArea, maxCut, maxFill,
//   net (cut − fill), loose (déblai foisonné), balance (loose − fill : > 0 excédent à évacuer, < 0 apport nécessaire), trucks, talus, data }.
export function earthwork(g, fp, target, opt = {}) {
  const { swell = SWELL, slope = 0, truck = TRUCK, cells = true } = opt, a = g.cell * g.cell, data = [];
  let cut = 0, fill = 0, cutArea = 0, fillArea = 0, maxCut = 0, maxFill = 0;
  for (const c of fp.cells) {
    if (Number.isNaN(c.z)) continue;
    const d = c.z - target, s = c.w * a;
    if (d > 0) { cut += d * s; cutArea += s; if (d > maxCut) maxCut = d; } else if (d < 0) { fill -= d * s; fillArea += s; if (-d > maxFill) maxFill = -d; }
    if (cells) data.push({ x: c.x, y: c.y, z: c.z, d, w: c.w, talus: false });
  }
  const tal = slope > 0 && fp.area > 0 ? talus(g, fp, target, slope, cells ? data : []) : null;
  if (tal) { cut += tal.cut; fill += tal.fill; }
  const loose = cut * swell, balance = loose - fill, total = fp.area + fp.missing;
  return { target, area: fp.area, missing: fp.missing, noData: total ? fp.missing / total : 0, cut, fill, cutArea, fillArea, maxCut, maxFill, net: cut - fill, swell, loose, balance, trucks: Math.ceil(Math.abs(balance) / truck - 0.05), talus: tal, data };
}

// Altitude cible où le déblai foisonné égale le remblai (dichotomie entre le point bas et le point haut : le bilan décroît quand la cible monte)
export function balanceAltitude(g, fp, opt = {}) {
  let lo = fp.zMin, hi = fp.zMax;
  if (!(hi > lo)) return lo;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    if (earthwork(g, fp, mid, { ...opt, cells: false }).balance > 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// L'équilibre existe-t-il entre le point bas et le point haut ? Avec des talus, pas toujours : sur une butte aux flancs plus raides que le talus,
// le remblai de talus dépasse le déblai dès le point bas ; dans un creux, le déblai de talus dépasse le remblai jusqu'au point haut.
// Renvoie 0 si l'équilibre est encadré, −1 si le bilan est déjà déficitaire au point bas, 1 s'il est encore excédentaire au point haut (tol en m³).
export function balanceGap(g, fp, opt = {}, tol = 0.5) {
  if (!(fp.zMax > fp.zMin)) return 0;
  const o = { ...opt, cells: false };
  return earthwork(g, fp, fp.zMin, o).balance < -tol ? -1 : earthwork(g, fp, fp.zMax, o).balance > tol ? 1 : 0;
}
