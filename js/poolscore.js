// Détection indicative des piscines extérieures : logique pure (aucun DOM, aucun réseau), testable seule.
// Chaîne : masque « eau de piscine » par couleur sur l'orthophoto → composantes connexes → filtres de forme → contrôle par le nuage LiDAR → score de confiance.

// Seuils de couleur par sensibilité. Teinte en degrés (0 = rouge, 120 = vert, 240 = bleu), saturation et clarté entre 0 et 1.
// Réglés sur des orthophotos IGN à 0,25 m/px : lotissements de Montpellier, Mougins, Antibes, Aix, Saint-Estève (bassins) ; vieille ville d'Annecy, Chambéry, Grenoble, Nîmes (toits bleutés,
// ardoises, véhicules, bâches, panneaux solaires, terrains de sport). L'eau d'un bassin au soleil est un cyan pâle à turquoise (teinte 165-200°) ; un toit d'ardoise, un véhicule ou une bâche
// sont d'un bleu plus froid (205-220°) et plus sombre. Trois familles de pixels :
//  - eau claire (vb, sb, hb) : très claire, même peu saturée, mais cyan (teinte ≤ hb) ; c'est la signature des bassins pâles ;
//  - eau franche (v, s, gap) : bleu-turquoise saturé et moyennement clair ;
//  - eau sombre (vd, sd) : bassin à l'ombre ou à fond foncé, très saturé.
export const SENS = {
  low: { h0: 165, h1: 205, s: 0.3, v: 0.5, gap: 44, sd: 0.45, vd: 0.4, vb: 0.84, sb: 0.2, hb: 198, keep: 50 },
  normal: { h0: 158, h1: 214, s: 0.22, v: 0.4, gap: 30, sd: 0.38, vd: 0.27, vb: 0.78, sb: 0.14, hb: 204, keep: 36 },
  high: { h0: 152, h1: 222, s: 0.19, v: 0.36, gap: 26, sd: 0.34, vd: 0.25, vb: 0.74, sb: 0.12, hb: 208, keep: 30 },
};
export const sensOf = (id) => SENS[id] || SENS.normal;

// RVB 0-255 → [teinte 0-360, saturation 0-1, clarté 0-1]
export function rgbToHsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return [h, mx ? d / mx : 0, mx / 255];
}

// Force de la couleur « eau de piscine » : 0 si le pixel n'en est pas, sinon 1 à 255 (saturation × clarté, pour noter la qualité de la teinte).
// Le rouge doit être la plus faible des trois composantes ; d = écart entre la composante dominante et le rouge, qui écarte les gris bleutés.
export function poolColor(r, g, b, t = SENS.normal) {
  const mx = g > b ? g : b, mn = g > b ? b : g, d = mx - r;
  if (r >= mn || d < 12) return 0;
  const bright = mx >= t.vb * 255 && d >= t.sb * mx, sunny = mx >= t.v * 255 && d >= t.gap && d >= t.s * mx, dark = mx >= t.vd * 255 && d >= t.sd * mx;
  if (!bright && !sunny && !dark) return 0;
  const h = mx === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
  if (h < t.h0 || h > t.h1 || (!sunny && !dark && h > t.hb)) return 0;
  return Math.max(1, Math.min(255, Math.round(d * 1.5686))); // = (d / mx) × (mx / 255) × 400
}

// Contexte d'un pixel qui n'est pas de l'eau, sur un octet (bit 7 à 0) : 1 = clair et peu saturé (margelle, dallage, plage, mur blanc), 2 = végétation, 3 = très sombre (ombre, bitume noir), 0 = autre.
// Pour un pixel d'eau (bit 7 à 1) : teinte sur 3 bits (cases de 12° à partir de 150°) et clarté sur 4 bits.
export function pixelCtx(r, g, b, water) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (water) {
    const d = mx - mn, h = mx === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
    return 128 | (Math.max(0, Math.min(7, Math.floor((h - 150) / 12))) << 4) | Math.min(15, Math.floor((mx / 255) * 16));
  }
  if (mx < 62) return 3;
  if (mx >= 170 && mx - mn <= 0.2 * mx) return 1;
  if (g >= r && g > b + 8 && g - Math.min(r, b) > 14) return 2;
  return 0;
}
const decodeHue = (c) => 150 + (((c >> 4) & 7) + 0.5) * 12, decodeVal = (c) => ((c & 15) + 0.5) / 16;

// Écrit le masque d'un morceau d'image RVBA (w × h) dans le masque global (largeur W) à partir du pixel (ox, oy). Les pixels transparents (pas de photo) sont ignorés.
// `ctx` (facultatif, même taille que le masque) reçoit en plus le contexte de chaque pixel (voir pixelCtx) : teinte et clarté de l'eau, nature de ce qui entoure le bassin.
export function maskChunk(data, w, h, t, mask, W, ox = 0, oy = 0, ctx = null) {
  let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0, k = y * w * 4, m = (oy + y) * W + ox; x < w; x++, k += 4, m++) {
    const v = data[k + 3] < 8 ? 0 : poolColor(data[k], data[k + 1], data[k + 2], t);
    mask[m] = v; if (v) n++;
    if (ctx && data[k + 3] >= 8) ctx[m] = pixelCtx(data[k], data[k + 1], data[k + 2], !!v);
  }
  return n;
}

// Bouche les trous d'un pixel (reflets, ligne de nage, flou JPEG) : un pixel vide dont au moins 6 des 8 voisins sont de l'eau en devient (force moyenne des voisins).
export function closeMask(mask, W, H) {
  const add = [], o1 = -W - 1, o2 = -W, o3 = -W + 1, o4 = W - 1, o5 = W + 1;
  for (let y = 1; y < H - 1; y++) for (let x = 1, k = y * W + 1; x < W - 1; x++, k++) {
    if (mask[k]) continue;
    const a = mask[k + o1], b = mask[k + o2], c = mask[k + o3], d = mask[k - 1], e = mask[k + 1], f = mask[k + o4], g = mask[k + W], h = mask[k + o5];
    const cnt = (a ? 1 : 0) + (b ? 1 : 0) + (c ? 1 : 0) + (d ? 1 : 0) + (e ? 1 : 0) + (f ? 1 : 0) + (g ? 1 : 0) + (h ? 1 : 0);
    if (cnt >= 6) add.push(k, Math.round((a + b + c + d + e + f + g + h) / cnt));
  }
  for (let i = 0; i < add.length; i += 2) mask[add[i]] = add[i + 1];
  return add.length / 2;
}

// Composantes connexes (8 voisins) du masque. Renvoie celles de minPx à maxPx pixels : { n, x0, y0, x1, y1, px (indices des pixels), q (force moyenne de la couleur) }.
// Les composantes trop grandes (lac, rivière, grand toit) sont comptées dans `big` puis oubliées ; si `near` est fourni ({ cell, w, grid }), les cases de `cell` pixels
// qu'elles touchent y sont marquées, pour écarter ensuite les éclats de couleur qui les bordent. Le masque est consommé (pixels visités remis à 0).
export function components(mask, W, H, minPx = 1, maxPx = Infinity, near = null) {
  const out = []; let buf = new Int32Array(4096), big = 0;
  for (let k0 = 0; k0 < mask.length; k0++) {
    if (!mask[k0]) continue;
    let n = 0, head = 0, q = mask[k0], x0 = W, y0 = H, x1 = -1, y1 = -1;
    buf[n++] = k0; mask[k0] = 0;
    while (head < n) {
      const k = buf[head++], x = k % W, y = (k - x) / W;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; if (xx < 0 || xx >= W) continue;
          const j = yy * W + xx; if (!mask[j]) continue;
          q += mask[j]; mask[j] = 0;
          if (n === buf.length) { const nb = new Int32Array(n * 2); nb.set(buf); buf = nb; }
          buf[n++] = j;
        }
      }
    }
    if (n > maxPx) { big++; if (near) for (let i = 0; i < n; i++) { const x = buf[i] % W; near.grid[Math.floor((buf[i] - x) / W / near.cell) * near.w + Math.floor(x / near.cell)] = 1; } }
    else if (n >= minPx) out.push({ n, x0, y0, x1, y1, px: buf.slice(0, n), q: q / n });
  }
  out.big = big;
  return out;
}

// Forme d'une composante, en pixels : centre de la boîte englobante orientée selon l'axe principal (longueur × largeur), taux de remplissage, allongement, compacité.
// Le périmètre compte les côtés de pixel exposés, corrigé de l'effet d'escalier (× π/4) ; compacité = 4πA/P² (1 pour un disque, ≈ 0,7 pour un rectangle 2 × 1).
export function shapeOf(c, W) {
  const n = c.n, px = c.px;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { const x = px[i] % W; sx += x; sy += (px[i] - x) / W; }
  const cx = sx / n, cy = sy / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) { const x = px[i] % W, dx = x - cx, dy = (px[i] - x) / W - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(ang), uy = Math.sin(ang);
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1, bits = new Uint8Array(bw * bh);
  for (let i = 0; i < n; i++) {
    const x = px[i] % W, y = (px[i] - x) / W, dx = x - cx, dy = y - cy, a = dx * ux + dy * uy, b = dy * ux - dx * uy;
    if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b;
    bits[(y - c.y0) * bw + (x - c.x0)] = 1;
  }
  let per = 0;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    if (!bits[y * bw + x]) continue;
    if (!x || !bits[y * bw + x - 1]) per++; if (x === bw - 1 || !bits[y * bw + x + 1]) per++;
    if (!y || !bits[(y - 1) * bw + x]) per++; if (y === bh - 1 || !bits[(y + 1) * bw + x]) per++;
  }
  per *= Math.PI / 4;
  const len = a1 - a0 + 1, wid = b1 - b0 + 1;
  // centre de la boîte orientée (et non du barycentre : une forme en haricot ou en L n'y est pas centrée)
  const ac = (a0 + a1) / 2, bc = (b0 + b1) / 2, bx = cx + ac * ux - bc * uy, by = cy + ac * uy + bc * ux;
  return { cx: bx + 0.5, cy: by + 0.5, ang, len, wid, fill: n / (len * wid), elong: len / wid, compact: Math.min(1, (4 * Math.PI * n) / (per * per)), bits, bw, bh };
}

// Filtres de forme (longueurs en mètres). Renvoie null si la forme est plausible, sinon la raison du rejet.
export const SHAPE = { minArea: 8, maxArea: 150, maxElong: 4.5, minFill: 0.55, minCompact: 0.4, minWid: 2 };
export function shapeReject(area, len, wid, fill, compact, o = SHAPE) {
  if (area < o.minArea) return 'petit';
  if (area > o.maxArea) return 'grand';
  if (wid < o.minWid) return 'étroit';
  if (len / wid > o.maxElong) return 'allongé';
  if (fill < o.minFill) return 'creux';
  if (compact < o.minCompact) return 'découpé';
  return null;
}

// Teinte et clarté moyennes de l'eau d'une composante, et nature de ce qui entoure le bassin (couronne de 2,5 m autour de la boîte, hors bassin), d'après le plan de contexte (voir pixelCtx).
// ring = { bright (margelle, dallage clair), green (jardin), dark (ombre, bitume noir) } : parts de la couronne, ou null sans plan de contexte.
function colorContext(c, s, ctx, W, H, res) {
  let sh = 0, sv = 0, n = 0;
  for (let i = 0; i < c.n; i++) { const v = ctx[c.px[i]]; if (v & 128) { sh += decodeHue(v); sv += decodeVal(v); n++; } }
  const m = Math.ceil(2.5 / res), x0 = Math.max(0, c.x0 - m), y0 = Math.max(0, c.y0 - m), x1 = Math.min(W, c.x0 + s.bw + m), y1 = Math.min(H, c.y0 + s.bh + m);
  let rn = 0, rb = 0, rg = 0, rd = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const bx = x - c.x0, by = y - c.y0; if (bx >= 0 && by >= 0 && bx < s.bw && by < s.bh && s.bits[by * s.bw + bx]) continue;
    const v = ctx[y * W + x]; if (v & 128) continue; // de l'eau voisine : ni dallage ni jardin
    rn++; if (v === 1) rb++; else if (v === 2) rg++; else if (v === 3) rd++;
  }
  return { hue: n ? sh / n : 0, val: n ? sv / n : 0, ring: rn >= 20 ? { bright: rb / rn, green: rg / rn, dark: rd / rn } : null };
}

// Candidats « couleur + forme » (et loin d'une grande étendue d'eau) d'un masque d'une résolution de `res` m/px : { px, py (centre, pixels), area, len, wid, ang, fill, compact, q, hue, val, ring, bits, x0, y0, bw, bh }.
// Renvoie aussi le décompte des rejets par raison (diagnostic et tests). hue (degrés) et val (0-1) valent 0 et ring null sans plan de contexte `ctx`.
export function candidates(mask, W, H, res, o = {}, ctx = null) {
  const sh = { ...SHAPE, ...o }, a = res * res;
  const cell = Math.max(4, Math.round(10 / res)), nw = Math.ceil(W / cell), nh = Math.ceil(H / cell), near = { cell, w: nw, grid: new Uint8Array(nw * nh) };
  const comps = components(mask, W, H, Math.max(4, Math.floor(sh.minArea / a)), Math.ceil(sh.maxArea / a), near);
  const out = [], rejects = { grand: comps.big };
  const byWater = (x, y) => { // une grande étendue de la même couleur (lac, rivière, bassin de plus de maxArea) à moins de 10 à 20 m
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = gx + dx, Y = gy + dy; if (X >= 0 && Y >= 0 && X < nw && Y < nh && near.grid[Y * nw + X]) return true; }
    return false;
  };
  for (const c of comps) {
    const s = shapeOf(c, W), area = c.n * a, len = s.len * res, wid = s.wid * res;
    const why = shapeReject(area, len, wid, s.fill, s.compact, sh) || (byWater(s.cx, s.cy) ? 'rive' : null);
    if (why) { rejects[why] = (rejects[why] || 0) + 1; continue; }
    const k = ctx ? colorContext(c, s, ctx, W, H, res) : { hue: 0, val: 0, ring: null };
    out.push({ px: s.cx, py: s.cy, area, len, wid, ang: s.ang, fill: s.fill, compact: s.compact, q: c.q, hue: k.hue, val: k.val, ring: k.ring, bits: s.bits, x0: c.x0, y0: c.y0, bw: s.bw, bh: s.bh });
  }
  out.rejects = rejects;
  return out;
}

// Contrôle par le nuage. cands : candidats ; geo : { x0, y1, res } = coin nord-ouest de l'image dans le repère de la scène et mètres par pixel ;
// s : nuage (pos relatives, cls, n) ; gz(x, y) : altitude du sol ; slope(x, y) : pente du sol en degrés (facultatif).
// Remplit c.lidar = { nIn, nBld, nHigh, nWat, nRing, nWatRing, nGnd, dIn, dRing (points/m²), slope, ref } en un seul passage sur les points.
// Couronne : la boîte englobante élargie de `margin` m, moins le bassin. Classes 65 (artefacts) et 66 (points virtuels) ignorées.
// nHigh = points de l'emprise qui dépassent le sol de plus de HIGH_DZ (0,8 m : un véhicule, une bâche tendue, un auvent, un parasol) ou classés végétation moyenne / haute, pont, sursol pérenne,
// hors bâtiments (classe 6, comptés à part) et eau (9). Les points classés « sol » (2) ne comptent jamais comme hauts. La hauteur est mesurée par rapport au sol des environs : `ref` est la médiane
// de l'écart au sol modélisé des points « sol » de la couronne (le modèle de sol, lissé, peut s'écarter d'un mètre dans une rue en pente), bornée à ±1,5 m.
export const HIGH_DZ = 0.8;
const median = (a) => { const b = Float64Array.from(a).sort(); return b.length ? b[b.length >> 1] : 0; };
export function cloudStats(cands, geo, s, gz, slope = null, margin = 3) {
  const m = Math.ceil(margin / geo.res), cellPx = Math.max(8, Math.ceil(4 / geo.res));
  cands.forEach((c) => {
    c.lidar = { nIn: 0, nBld: 0, nHigh: 0, nWat: 0, nRing: 0, nWatRing: 0, nGnd: 0, dIn: 0, dRing: 0, slope: 0, ref: 0 };
    c.ex = [c.x0 - m, c.y0 - m, c.x0 + c.bw + m, c.y0 + c.bh + m]; c.inDz = []; c.inCl = []; c.ringGnd = [];
  });
  if (cands.length) { // grille grossière (cases de cellPx pixels) → candidats dont la boîte élargie touche la case ; tableau plat, bien plus rapide qu'une Map sur des millions de points
    let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
    for (const c of cands) { gx0 = Math.min(gx0, Math.floor(c.ex[0] / cellPx)); gy0 = Math.min(gy0, Math.floor(c.ex[1] / cellPx)); gx1 = Math.max(gx1, Math.floor(c.ex[2] / cellPx)); gy1 = Math.max(gy1, Math.floor(c.ex[3] / cellPx)); }
    const gw = gx1 - gx0 + 1, cells = new Array(gw * (gy1 - gy0 + 1));
    cands.forEach((c, i) => {
      for (let gy = Math.floor(c.ex[1] / cellPx); gy <= Math.floor(c.ex[3] / cellPx); gy++) for (let gx = Math.floor(c.ex[0] / cellPx); gx <= Math.floor(c.ex[2] / cellPx); gx++) {
        const key = (gy - gy0) * gw + gx - gx0; (cells[key] || (cells[key] = [])).push(i);
      }
    });
    for (let i = 0; i < s.n; i++) {
      const cl = s.cls[i]; if (cl === 65 || cl === 66) continue;
      const x = s.pos[3 * i], y = s.pos[3 * i + 1], fx = (x - geo.x0) / geo.res, fy = (geo.y1 - y) / geo.res;
      const gx = Math.floor(fx / cellPx) - gx0, gy = Math.floor(fy / cellPx) - gy0;
      if (gx < 0 || gy < 0 || gx >= gw || gy > gy1 - gy0) continue;
      const l = cells[gy * gw + gx]; if (!l) continue;
      const ix = Math.floor(fx), iy = Math.floor(fy); let dz = NaN;
      for (const ci of l) {
        const c = cands[ci]; if (ix < c.ex[0] || iy < c.ex[1] || ix >= c.ex[2] || iy >= c.ex[3]) continue;
        const bx = ix - c.x0, by = iy - c.y0, L = c.lidar;
        if (dz !== dz) dz = s.pos[3 * i + 2] - gz(x, y);
        if (bx >= 0 && by >= 0 && bx < c.bw && by < c.bh && c.bits[by * c.bw + bx]) {
          L.nIn++;
          if (cl === 6) L.nBld++; else if (cl === 9) L.nWat++; else if (cl === 2) L.nGnd++; else { c.inDz.push(dz); c.inCl.push(cl); }
        } else { L.nRing++; if (cl === 9) L.nWatRing++; else if (cl === 2 && dz === dz) c.ringGnd.push(dz); }
      }
    }
  }
  const a = geo.res * geo.res;
  for (const c of cands) {
    const L = c.lidar, ringPx = (c.bw + 2 * m) * (c.bh + 2 * m) - c.area / a;
    L.ref = c.ringGnd.length >= 4 ? Math.max(-1.5, Math.min(1.5, median(c.ringGnd))) : 0;
    for (let i = 0; i < c.inDz.length; i++) { const cl = c.inCl[i]; if (c.inDz[i] - L.ref > HIGH_DZ || cl === 4 || cl === 5 || cl === 17 || cl === 64) L.nHigh++; }
    L.dIn = L.nIn / c.area; L.dRing = ringPx > 0 ? L.nRing / (ringPx * a) : 0;
    if (slope) L.slope = slope(geo.x0 + c.px * geo.res, geo.y1 - c.py * geo.res);
    delete c.inDz; delete c.inCl; delete c.ringGnd;
  }
  return cands;
}

// Score « photo » d'un candidat (0-100) : ce que la seule orthophoto dit, sans le nuage.
// Un bassin au soleil est cyan clair (teinte ≤ 198°, clarté ≥ 0,62) ; un toit d'ardoise, un véhicule ou une bâche sont d'un bleu plus froid (> 204°) ou plus sombres ;
// la taille d'un véhicule (moins de 12 m², ou long et étroit) et l'absence de margelle ou de jardin autour (route, toiture) pèsent contre. Sans plan de contexte (hue = 0), seuls forme et saturation comptent.
export function photoScore(c) {
  let sc = 30;
  sc += c.q < 48 ? -8 : Math.min(10, Math.max(0, (c.q - 60) / 6)); // couleur franche : turquoise saturé et clair ; terne et sombre : plutôt une ombre bleutée
  if (c.hue > 0) {
    if (c.hue <= 198 && c.val >= 0.62) sc += 14; else if (c.hue <= 204) sc += 4; else sc -= 10;
    if (c.val < 0.5) sc -= 6;
  }
  sc += c.fill >= 0.8 ? 10 : c.fill >= 0.68 ? 6 : c.fill < 0.62 ? -4 : 0; // remplit bien sa boîte orientée : rectangle ou ovale net
  sc += c.compact >= 0.6 ? 4 : 0;
  sc += c.area >= 15 && c.area <= 90 ? 4 : c.area < 12 ? -8 : 0; // tailles courantes d'un bassin privé ; un petit objet bleu est plutôt un véhicule, une bâche
  if (c.len / c.wid > 3) sc -= 8; // long et étroit : une file de véhicules, une gouttière, un couloir de nage de 25 m mis à part
  if (c.ring) { if (c.ring.bright >= 0.3) sc += 6; else if (c.ring.bright + c.ring.green < 0.1) sc -= 6; }
  return sc;
}

// Score de confiance 0-100 d'un candidat, ou null s'il est rejeté par le nuage (sur un bâtiment, au-dessus du sol, sol trop pentu).
// Sans point LiDAR autour (nuage partiel), le candidat est gardé sur la seule photo, avec une confiance réduite et plafonnée à 59 (« possible »).
// « Probable » (≥ 60) est rare : couleur franche et forme nette, au moins 12 points LiDAR dans l'emprise et autour, aucun point haut dans l'emprise, et une confirmation d'eau (points classés eau ou densité nettement plus faible que autour).
export function scorePool(c) {
  const L = c.lidar, seen = L && L.nIn + L.nRing >= 6;
  let sc = photoScore(c);
  if (!seen) return Math.round(Math.max(0, Math.min(59, sc - 10))); // jamais « probable » sur la seule photo
  const up = L.nIn ? (L.nBld + L.nHigh) / L.nIn : 0;
  if (L.nIn >= 4 && up > 0.25) return null; // toit bleu, bâche sur une terrasse, véhicule, auvent : un bassin n'a pas de point au-dessus du sol
  if (L.slope > 25) return null; // un bassin n'est pas sur un talus
  if (L.nWatRing >= 6 && L.nWatRing > 0.3 * L.nRing) return null; // de l'eau tout autour : morceau de lac, de rivière ou d'étang
  if (L.nIn >= 4 && up > 0.08) sc -= 14;
  if (L.slope > 12) sc -= 8;
  let conf = false; // le nuage confirme la présence d'eau
  if (up <= 0.08) { // les confirmations ne valent que sans point haut dans l'emprise
    if (L.nWat > 0) { sc += L.nWat >= 3 ? 12 : 6; conf = true; } // points classés « eau » dans l'emprise
    if (L.dRing > 0.5 && L.dIn < 0.5 * L.dRing) { sc += 8; conf = true; } // l'eau renvoie mal le laser : densité nettement plus faible qu'autour
    else if (L.dRing > 0.5 && L.dIn < 0.8 * L.dRing) { sc += 4; conf = true; }
  }
  const franc = c.hue > 0 && c.hue <= 204 && c.val >= 0.55 && c.q >= 60 && c.area >= 12 && c.len / c.wid <= 3.2;
  if (sc >= 60 && !(franc && conf && L.nIn + L.nRing >= 12 && up <= 0.05)) sc = 59; // un terrain de sport ou une bâche au sol, bien posés, ne sont jamais « probables » faute de confirmation d'eau
  return Math.round(Math.max(0, Math.min(100, sc)));
}
export const poolLabel = (score) => (score >= 60 ? 'probable' : 'possible');

// Chaîne complète sur un masque déjà calculé. geo : { x0, y1, res } (repère de la scène) ; s, gz, slope : nuage et sol (s = null : photo seule).
// Renvoie les piscines triées par confiance : { x, y, z, area, len, wid, ang (radians, depuis l'est, sens trigonométrique), score, label, lidar, ring (contour orienté, repère de la scène) }.
export function detectPools(mask, W, H, geo, s, gz, { sens = 'normal', slope = null, minArea, maxArea, ctx = null } = {}) {
  const o = {}; if (minArea) o.minArea = minArea; if (maxArea) o.maxArea = maxArea;
  const cands = candidates(mask, W, H, geo.res, o, ctx), keep = sensOf(sens).keep, out = [];
  if (s) cloudStats(cands, geo, s, gz, slope);
  let onBuilding = 0, weak = 0;
  for (const c of cands) {
    const score = scorePool(c);
    if (score == null) { onBuilding++; continue; }
    if (score < keep) { weak++; continue; }
    const x = geo.x0 + c.px * geo.res, y = geo.y1 - c.py * geo.res, ang = -c.ang; // l'axe y de l'image descend : l'angle change de signe
    const ux = Math.cos(ang), uy = Math.sin(ang), hl = c.len / 2, hw = c.wid / 2;
    const ring = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw], [-hl, -hw]].map(([a, b]) => [x + a * ux - b * uy, y + a * uy + b * ux]);
    out.push({ x, y, z: gz ? gz(x, y) : 0, area: c.area, len: c.len, wid: c.wid, ang, score, label: poolLabel(score), lidar: s ? c.lidar : null, ring });
  }
  out.sort((a, b) => b.score - a.score || b.area - a.area);
  out.rejects = { ...cands.rejects, bâti: onBuilding, faible: weak };
  return out;
}

// Plan de téléchargement de l'orthophoto : résolution (m/px) et morceaux [{ box (Lambert-93), w, h, ox, oy }] couvrant l'emprise.
// 0,25 m/px tant que l'image entière tient dans `maxPx` pixels, plus grossier au-delà (les petits bassins échappent alors à la détection).
export function tilePlan(bbox, { res = 0.25, maxPx = 24e6, chunk = 2048 } = {}) {
  const [x0, y0, x1, y1] = bbox, sx = x1 - x0, sy = y1 - y0;
  res = Math.max(res, Math.sqrt((sx * sy) / maxPx));
  const W = Math.max(1, Math.round(sx / res)), H = Math.max(1, Math.round(sy / res)), tiles = [];
  for (let oy = 0; oy < H; oy += chunk) for (let ox = 0; ox < W; ox += chunk) {
    const w = Math.min(chunk, W - ox), h = Math.min(chunk, H - oy);
    tiles.push({ box: [x0 + (ox / W) * sx, y1 - ((oy + h) / H) * sy, x0 + ((ox + w) / W) * sx, y1 - (oy / H) * sy], w, h, ox, oy });
  }
  return { res: sx / W, W, H, tiles };
}
