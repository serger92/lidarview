// Volume de projet (esquisse) : emprise polygonale, hauteur, chiffres clés et ombre portée sur un sol plan. Logique pure, sans interface.
// Les anneaux sont des listes de sommets [x, y] en mètres (x vers l'est, y vers le nord), sans répétition du premier sommet.
import { pointInRing, ringBox } from './geom.js';
import { sunPosition } from './sun.js';

export const LEVEL_H = 3; // hauteur d'un niveau pour la surface de plancher indicative
export const MIN_SUN = 1; // en dessous de cette hauteur du soleil (°), l'ombre est trop longue pour avoir un sens

// Aire signée (formule du lacet) : positive si l'anneau tourne dans le sens trigonométrique
export function signedArea(ring) {
  let s = 0;
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}
export const ringPerimeter = (ring) => ring.reduce((t, a, i) => { const b = ring[(i + 1) % ring.length]; return t + Math.hypot(b[0] - a[0], b[1] - a[1]); }, 0);

// Retire les sommets répétés (dont la fermeture explicite) et impose le sens trigonométrique
export function normalizeRing(ring, eps = 0.01) {
  const out = [];
  for (const p of ring) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > eps) out.push([p[0], p[1]]); }
  while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= eps) out.pop();
  return signedArea(out) < 0 ? out.reverse() : out;
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const within = (a, b, p) => Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
// Les segments [a, b] et [c, d] se coupent ou se touchent
export function segmentsCross(a, b, c, d) {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return (d1 === 0 && within(c, d, a)) || (d2 === 0 && within(c, d, b)) || (d3 === 0 && within(a, b, c)) || (d4 === 0 && within(a, b, d));
}

// Vrai si deux côtés non voisins de l'anneau se coupent (contour « en huit »)
export function selfIntersects(ring) {
  const n = ring.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue; // le dernier côté touche le premier par construction
    if (segmentsCross(ring[i], ring[(i + 1) % n], ring[j], ring[(j + 1) % n])) return true;
  }
  return false;
}

// Rectangle de coins opposés a et b, dont les côtés suivent la direction ang (radians, 0 = axe x) et sa perpendiculaire
export function rectRing(a, b, ang = 0) {
  const u = [Math.cos(ang), Math.sin(ang)], v = [-u[1], u[0]], dx = b[0] - a[0], dy = b[1] - a[1];
  const du = dx * u[0] + dy * u[1], dv = dx * v[0] + dy * v[1];
  return [[a[0], a[1]], [a[0] + du * u[0], a[1] + du * u[1]], [b[0], b[1]], [a[0] + dv * v[0], a[1] + dv * v[1]]];
}
// Direction horizontale « vers la droite de l'écran » d'une matrice vue-projection (colonnes en premier) : la rotation de la vue autour de la verticale
export const viewAngle = (M) => Math.atan2(M[4], M[0]);

// Sol sous l'emprise : zAt(x, y) est lu sur une grille régulière à l'intérieur de l'anneau et à ses sommets → { min, mean, n }
export function sampleGround(ring, zAt) {
  const [x0, y0, x1, y1] = ringBox(ring), step = Math.max(0.25, Math.max(x1 - x0, y1 - y0) / 40);
  let min = Infinity, sum = 0, n = 0;
  const add = (x, y) => { const z = zAt(x, y); if (Number.isFinite(z)) { if (z < min) min = z; sum += z; n++; } };
  for (const p of ring) add(p[0], p[1]);
  for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) if (pointInRing(x, y, ring)) add(x, y);
  return n ? { min, mean: sum / n, n } : { min: NaN, mean: NaN, n: 0 };
}
// Altitude de la base : 'low' = sol le plus bas sous l'emprise, 'mean' = sol moyen, 'alt' = valeur saisie (repli sur le sol le plus bas si elle manque)
export const baseAltitude = (sample, mode, alt) => (mode === 'alt' && Number.isFinite(alt) ? alt : mode === 'mean' ? sample.mean : sample.min);

// Chiffres d'un volume à toit plat : emprise, périmètre, volume, altitudes, niveaux de 3 m et surface de plancher indicative
export function massingFigures(ring, h, base = 0) {
  const r = normalizeRing(ring), area = Math.abs(signedArea(r)), levels = Math.max(1, Math.floor(h / LEVEL_H + 1e-9));
  return { vertices: r.length, area, perimeter: ringPerimeter(r), volume: area * h, base, top: base + h, levels, floorArea: area * levels, crossed: selfIntersects(r) };
}

// Enveloppe convexe (chaîne monotone d'Andrew), dans le sens trigonométrique, sans points alignés ; coordonnées arrondies au micromètre pour absorber les arrondis
export function convexHull(pts) {
  const p = pts.map((q) => [Math.round(q[0] * 1e6) / 1e6, Math.round(q[1] * 1e6) / 1e6]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).filter((q, i, s) => !i || q[0] !== s[i - 1][0] || q[1] !== s[i - 1][1]);
  if (p.length < 3) return p.map((q) => [q[0], q[1]]);
  const half = (list) => { const h = []; for (const q of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  return [...half(p), ...half([...p].reverse())].map((q) => [q[0], q[1]]);
}

// Décalage au sol du sommet d'un objet de hauteur h : à l'opposé du soleil (azimut en ° depuis le nord, sens horaire ; hauteur en °). null si le soleil est trop bas
export function shadowOffset(h, azimuth, elevation) {
  if (!(elevation > MIN_SUN) || !(h > 0)) return null;
  const L = h / Math.tan((elevation * Math.PI) / 180), a = (azimuth * Math.PI) / 180;
  return [-L * Math.sin(a), -L * Math.cos(a)];
}

// Ombre exacte d'une emprise quelconque décalée de o = [dx, dy] : l'emprise balayée le long de o, découpée en trapèzes qui ne se recouvrent pas.
// On travaille dans le repère (u le long de o, w en travers) : entre deux sommets consécutifs en w, l'emprise est une suite d'intervalles en u
// bornés par des côtés ; chaque intervalle est allongé de la portée, et les intervalles qui se rejoignent sont fusionnés.
export function shadowPieces(ring, o) {
  const L = Math.hypot(o[0], o[1]); if (!(L > 0) || ring.length < 3) return [];
  const d = [o[0] / L, o[1] / L], uw = ring.map((p) => [p[0] * d[0] + p[1] * d[1], p[1] * d[0] - p[0] * d[1]]);
  const back = (u, w) => [u * d[0] - w * d[1], u * d[1] + w * d[0]], ws = [...new Set(uw.map((p) => p[1]))].sort((a, b) => a - b), out = [];
  for (let k = 0; k + 1 < ws.length; k++) {
    const w0 = ws[k], w1 = ws[k + 1]; if (!(w1 - w0 > 1e-9)) continue;
    // côtés qui traversent la bande, avec leur abscisse u en bas (w0) et en haut (w1), triés de gauche à droite
    const cut = [];
    for (let i = 0; i < uw.length; i++) {
      const a = uw[i], b = uw[(i + 1) % uw.length], lo = a[1] < b[1] ? a : b, hi = lo === a ? b : a;
      if (lo[1] <= w0 && hi[1] >= w1) { const at = (w) => lo[0] + ((hi[0] - lo[0]) * (w - lo[1])) / (hi[1] - lo[1]); cut.push([at(w0), at(w1)]); }
    }
    cut.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    const iv = []; for (let i = 0; i + 1 < cut.length; i += 2) iv.push({ l: cut[i], r: [cut[i + 1][0] + L, cut[i + 1][1] + L] });
    // la bande est recoupée là où l'ombre d'un intervalle rejoint l'intervalle suivant : entre deux coupes, les fusions ne changent pas
    const ts = [0, 1];
    for (let i = 0; i + 1 < iv.length; i++) { const g0 = iv[i + 1].l[0] - iv[i].r[0], g1 = iv[i + 1].l[1] - iv[i].r[1]; if ((g0 > 0 && g1 < 0) || (g0 < 0 && g1 > 0)) ts.push(g0 / (g0 - g1)); }
    ts.sort((a, b) => a - b);
    for (let j = 0; j + 1 < ts.length; j++) {
      const ta = ts[j], tb = ts[j + 1], tm = (ta + tb) / 2; if (!(tb - ta > 1e-12)) continue;
      const at = (e, t) => e[0] + (e[1] - e[0]) * t, wa = w0 + (w1 - w0) * ta, wb = w0 + (w1 - w0) * tb;
      for (let i = 0; i < iv.length; i++) {
        const l = iv[i].l; while (i + 1 < iv.length && at(iv[i + 1].l, tm) <= at(iv[i].r, tm)) i++;
        const r = iv[i].r; out.push([back(at(l, ta), wa), back(at(r, ta), wa), back(at(r, tb), wb), back(at(l, tb), wb)]);
      }
    }
  }
  return out;
}

// Ombre portée d'un volume à toit plat sur un sol plan. Emprise convexe : l'enveloppe convexe de l'emprise et de l'emprise décalée, exacte.
// Emprise en L ou en U : l'enveloppe comblerait les creux, l'ombre est donc découpée en trapèzes exacts (shadowPieces).
// → { ring (enveloppe convexe), parts (anneaux à dessiner et à tester, sans recouvrement), convex, length (m, portée de l'ombre),
//     area (m², emprise comprise), cast (m², hors emprise), dx, dy } ou null
export function shadowRing(ring, h, azimuth, elevation) {
  const o = shadowOffset(h, azimuth, elevation); if (!o || ring.length < 3) return null;
  const hull = convexHull([...ring, ...ring.map((p) => [p[0] + o[0], p[1] + o[1]])]), own = Math.abs(signedArea(ring));
  const convex = Math.abs(Math.abs(signedArea(convexHull(ring))) - own) < 0.01, parts = convex ? [hull] : shadowPieces(ring, o);
  const area = parts.reduce((t, q) => t + Math.abs(signedArea(q)), 0);
  return { ring: hull, parts, convex, length: Math.hypot(o[0], o[1]), area, cast: Math.max(0, area - own), dx: o[0], dy: o[1] };
}

// Deux anneaux se recouvrent ou se touchent
export function ringsOverlap(a, b) {
  if (a.length < 3 || b.length < 3) return false;
  const A = ringBox(a), B = ringBox(b);
  if (A[2] < B[0] || B[2] < A[0] || A[3] < B[1] || B[3] < A[1]) return false;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (segmentsCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
  return pointInRing(a[0][0], a[0][1], b) || pointInRing(b[0][0], b[0][1], a);
}
// Nombre d'emprises voisines touchées par l'ombre (un anneau, ou la liste « parts » de shadowRing) ; celles qui recouvrent l'emprise du projet (bâtiment remplacé ou agrandi) ne comptent pas
export function shadedCount(shadow, footprint, rings) {
  const parts = typeof shadow[0]?.[0] === 'number' ? [shadow] : shadow;
  return rings.reduce((n, r) => n + (parts.some((q) => ringsOverlap(q, r)) && !ringsOverlap(footprint, r) ? 1 : 0), 0);
}

// Convergence des méridiens (°) au point (e, n) d'une grille projetée : gisement du nord géographique dans la grille, positif vers l'est de la grille.
// forward([e, n]) → [lon, lat] et inverse([lon, lat]) → [e, n] sont ceux de la projection (toWgs de geo.js pour le Lambert-93).
// Le gisement d'un astre dans la grille est son azimut géographique plus cette valeur.
export function gridConvergence(e, n, forward, inverse) {
  const [lon, lat] = forward([e, n]), [e1, n1] = inverse([lon, lat + 0.001]);
  const c = (Math.atan2(e1 - e, n1 - n) * 180) / Math.PI;
  return Number.isFinite(c) ? c : 0;
}

// Midi solaire (culmination du soleil) d'un jour donné : { ms (instant UTC), azimuth, elevation }
export function solarNoon(year, month, day, lat, lon) {
  const mid = Date.UTC(year, month - 1, day, 12) - lon * 240000; // midi solaire moyen ; l'équation du temps le décale de ±17 min au plus
  let best = null;
  for (let m = -30; m <= 30; m++) { const ms = mid + m * 60000, p = sunPosition(ms, lat, lon); if (!best || p.elevation > best.elevation) best = { ms, ...p }; }
  return best;
}
