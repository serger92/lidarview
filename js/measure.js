// Mesures sur le nuage 3D : information sur un point, distance, surface, profil en long.
// Le « picking » se fait sans GPU : on projette les points affichés à l'écran et on prend le plus proche de la caméra sous le curseur.
import { PathLayer, ScatterplotLayer, TextLayer, PointCloudLayer } from 'deck.gl';
import { $, classInfo, fmtLL } from './util.js';
import { state, hooks } from './state.js';
import { toWgs } from './geo.js';
import { groundZ } from './ground.js';
import { polygonVolumes, viewshed } from './analysis.js';
import { buildDsm } from './shadow.js';
import { pointHistory, undoKey } from './undo.js';
import { takeDraw, dropDraw } from './drawlock.js';
import { slopeStats, vegStats, lineOfSight, aspectName, roseSvg } from './zones.js';
import { flowOf, flowPath, catchment } from './hydro.js';
import { maxGrade } from './grade.js';
import { fmtLen, fmtArea, fmtM, fmtSlope as fmtSlopeU } from './units.js';

const hist = pointHistory(); // points retirés, pour « rétablir »
let tool = null; // 'info' | 'dist' | 'area' | 'volume' | 'view' | 'profile' | 'slope' | 'veg' | 'los' | 'flow'
let flow = null; // écoulement de l'eau depuis un point
let los = null; // résultat de la ligne de vue entre deux points
let vshed = null; // résultat de visibilité : { cells: Float32Array positions, visible, total, radius }
const isPoly = () => tool === 'area' || tool === 'volume' || tool === 'slope' || tool === 'veg';
let pts = []; // points choisis { x, y, z } en coordonnées relatives (z non étiré)
let closed = false; // surface terminée
let profile = null; // { a, b, data }

const HINT = {
  info: 'Clique un point du nuage pour voir ses attributs.',
  dist: 'Clique pour poser des points ; Retour arrière annule le dernier.',
  area: 'Clique pour dessiner un polygone, puis « Terminer » (ou Entrée).',
  volume: 'Dessine un polygone (Entrée pour terminer) : volumes de terrain par rapport à une altitude de référence.',
  view: 'Clique le point d\'observation : les surfaces visibles s\'affichent en vert.',
  profile: 'Clique deux points : début et fin de la ligne du profil.',
  slope: 'Dessine un polygone (Entrée pour terminer) : pente moyenne, orientation et dénivelé du terrain.',
  veg: 'Dessine un polygone (Entrée pour terminer) : couverture, hauteur de la végétation et arbre le plus haut.',
  flow: 'Clique un point du terrain : chemin de l\'eau vers l\'aval (bleu) et bassin versant amont (turquoise).',
  los: 'Clique deux points : on regarde du premier vers le second (œil et cible à 1,7 m du point choisi).',
};

// Clic franc : appui et relâchement presque au même endroit (≤ 5 px, 12 px au doigt) et rapprochés (≤ 600 ms) ; sinon c'est un glissement pour tourner la vue.
// À appeler dans l'écouteur « click » de el. Un clic sans appui préalable (clavier, script) est accepté.
export function tapGuard(el) {
  let down = null;
  el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now(), tol: e.pointerType === 'touch' ? 12 : 5 }; }, true);
  return (e) => { const d = down; down = null; return !d || (Math.hypot(e.clientX - d.x, e.clientY - d.y) <= d.tol && performance.now() - d.t <= 600); };
}

// ---------- Picking ----------
export function pickPoint(sx, sy, radius = 8) {
  const { deck, shown } = state;
  const vp = deck?.getViewports?.()[0];
  if (!vp || !shown?.m) return null;
  const M = vp.viewProjectionMatrix, W = vp.width, H = vp.height, k = +$('zscale').value;
  const { pos, m } = shown;
  let best = -1, bestW = Infinity;
  for (let i = 0; i < m; i++) {
    const x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2] * k;
    const w = M[3] * x + M[7] * y + M[11] * z + M[15];
    if (w <= 0 || w >= bestW) continue;
    const X = ((M[0] * x + M[4] * y + M[8] * z + M[12]) / w + 1) * 0.5 * W;
    const Y = (1 - (M[1] * x + M[5] * y + M[9] * z + M[13]) / w) * 0.5 * H;
    if (Math.abs(X - sx) <= radius && Math.abs(Y - sy) <= radius) { best = i; bestW = w; }
  }
  if (best < 0) return null;
  return { i: best, x: pos[3 * best], y: pos[3 * best + 1], z: pos[3 * best + 2] };
}

// ---------- Calculs ----------
const d3 = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
const dh = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

export function polygonArea(p) { // formule du lacet, en plan
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a.x * b.y - b.x * a.y; }
  return Math.abs(s) / 2;
}


function updateOut() {
  const out = $('measure-out');
  let html = HINT[tool] || 'Choisis un outil puis clique sur le nuage.';
  if (tool === 'dist' && pts.length > 1) {
    let tot3 = 0, toth = 0;
    const rows = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      tot3 += d3(a, b); toth += dh(a, b);
      rows.push(`<tr><td>${i}</td><td>${fmtLen(d3(a, b))}</td><td>${fmtLen(dh(a, b))}</td><td>${(b.z - a.z >= 0 ? '+' : '') + fmtM(b.z - a.z, 1)}</td></tr>`);
    }
    html = `<table><tr><th></th><th>3D</th><th>plan</th><th>Δ alt.</th></tr>${rows.join('')}</table><b>Total 3D ${fmtLen(tot3)} · plan ${fmtLen(toth)}</b>`;
  } else if (tool === 'area' && pts.length > 2) {
    let per = 0;
    for (let i = 0; i < pts.length; i++) per += dh(pts[i], pts[(i + 1) % pts.length]);
    const a = polygonArea(pts);
    html = `<b>${fmtArea(a)}</b> (${a.toFixed(0)} m² en plan)<br>Périmètre ${fmtLen(per)} · ${pts.length} sommets${closed ? '' : ' — en cours'}`;
  } else if (tool === 'volume' && pts.length > 2) {
    html = volumeHtml();
  } else if (tool === 'view' && vshed) {
    html = `<b>${((100 * vshed.visible) / vshed.total).toFixed(0)} %</b> de la surface visible dans ${vshed.radius} m<br>Observateur à ${fmtM(vshed.eye, 1)} d'altitude (œil à ${vshed.h} m du sol) · ${(vshed.visible * vshed.cell * vshed.cell / 10000).toFixed(1)} ha vus sur ${(vshed.total * vshed.cell * vshed.cell / 10000).toFixed(1)} ha`;
  } else if ((tool === 'slope' || tool === 'veg') && pts.length > 2) {
    html = closed ? (tool === 'slope' ? slopeHtml() : vegHtml()) : `${fmtArea(polygonArea(pts))} · ${pts.length} sommets — termine le polygone (Entrée) pour lancer l'analyse.`;
  } else if (tool === 'los' && los) {
    html = losHtml();
  } else if (tool === 'flow' && flow) {
    html = flowHtml();
  } else if (tool === 'profile' && pts.length === 2) {
    html = `Profil de ${fmtLen(dh(pts[0], pts[1]))} · dénivelé ${fmtM((pts[1].z - pts[0].z), 1)}`;
  }
  out.innerHTML = html;
  $('m-done').hidden = !isPoly() || closed || pts.length < 3;
  $('vol-box').hidden = !(tool === 'volume' && closed && pts.length > 2);
  $('view-box').hidden = tool !== 'view';
}

// ---------- Volumes ----------
const fmtVol = (v) => (v >= 1e6 ? (v / 1e6).toFixed(2) + ' hm³' : Math.round(v).toLocaleString('fr-FR') + ' m³');
function volumeHtml() {
  const s = state.store, g = state.ground;
  if (!g) return 'Le sol n\'est pas encore estimé : attends la fin du chargement.';
  if (!state.dsm) state.dsm = buildDsm(s, g);
  const oz = s.origin[2], per = pts.reduce((t, p, i) => t + dh(p, pts[(i + 1) % pts.length]), 0), ring = pts.map((p) => [p.x, p.y]);
  const first = polygonVolumes(g, state.dsm, ring, 0);
  if (!closed) return `<b>${fmtArea(first.area)}</b> de terrain · périmètre ${fmtLen(per)}<br>Termine le polygone (Entrée) pour calculer les volumes.`;
  if (!$('vol-ref').value) $('vol-ref').value = (first.groundMedian + oz).toFixed(1);
  const v = polygonVolumes(g, state.dsm, ring, +$('vol-ref').value - oz);
  return `<b>${fmtArea(v.area)}</b> de terrain · altitudes du sol de ${(first.groundMin + oz).toFixed(1)} à ${fmtM((first.groundMax + oz), 1)}<br>` +
    `<table><tr><td>Au-dessus du plan</td><td>${fmtVol(v.above)}</td></tr><tr><td>Sous le plan</td><td>${fmtVol(v.below)}</td></tr>` +
    `<tr><td>Bilan (au-dessus − sous)</td><td><b>${v.net >= 0 ? '+' : '−'}${fmtVol(Math.abs(v.net))}</b></td></tr>` +
    `<tr><td>Bâti et végétation</td><td>${fmtVol(v.objects)}</td></tr></table><small>Volumes sur la grille de sol (cellules de 4 m)${v.missing ? ` · ${v.missing} cellules sans sol ignorées` : ''}</small>`;
}

// ---------- Pente et exposition d'une zone ----------
const bar = (v) => `<span class="bar"><i style="width:${Math.round(v * 100)}%"></i></span>`;
function slopeHtml() {
  const g = state.ground, oz = state.store.origin[2];
  if (!g) return 'Le sol n\'est pas encore estimé : attends la fin du chargement.';
  const st = slopeStats(g, pts.map((p) => [p.x, p.y]));
  if (!st.n) return 'Zone trop petite ou hors du sol estimé.';
  const names = ['< 5° (plat)', '5–15°', '15–30°', '> 30° (raide)'];
  return `<b>Pente moyenne ${st.meanSlope.toFixed(1)}°</b> (${(Math.tan(st.meanSlope * Math.PI / 180) * 100).toFixed(0)} %) · max ${st.maxSlope.toFixed(0)}°<br>` +
    (st.aspect == null ? 'Terrain presque plat : pas d\'orientation dominante.' : `Orientation dominante <b>${aspectName(st.aspect)}</b> (${Math.round(st.aspect)}°) · cohérence ${Math.round(st.coherence * 100)} %`) +
    `<br>Altitude du sol de ${(st.zMin + oz).toFixed(1)} à ${fmtM((st.zMax + oz), 1)} · dénivelé ${fmtM((st.zMax - st.zMin), 1)}<br>` +
    `Surface ${fmtArea(st.area)} en plan · ${fmtArea(st.surface)} suivant la pente` +
    (st.aspect == null ? '' : `<div class="rose-box">${roseSvg(st.sectors)}<small>Rose des pentes : part du terrain orientée vers chaque direction</small></div>`) +
    `<table>${names.map((n, i) => `<tr><td>${n}</td><td>${bar(st.bands[i])} ${Math.round(st.bands[i] * 100)} %</td></tr>`).join('')}</table>`;
}

// ---------- Végétation d'une zone ----------
function vegHtml() {
  const s = state.store, g = state.ground, oz = s.origin[2];
  if (!g) return 'Le sol n\'est pas encore estimé : attends la fin du chargement.';
  const v = vegStats(s, g, pts.map((p) => [p.x, p.y]));
  if (!v) return 'Zone trop grande : dessine un polygone plus petit.';
  if (!v.nVeg) return 'Aucun point de végétation dans cette zone.';
  return `<b>Couverture de canopée ${Math.round(v.cover * 100)} %</b> (${fmtArea(v.canopyArea)} sur ${fmtArea(v.area)})<br>` +
    `Hauteur moyenne <b>${fmtM(v.meanHeight, 1)}</b> · 95 % sous ${fmtM(v.p95, 1)}<br>` +
    `Arbre le plus haut : <b>${fmtM(v.tallest.h, 1)}</b> (sommet à ${fmtM((v.tallest.z + oz), 0)} d'altitude)` +
    `<table><tr><td>Végétation basse</td><td>${v.counts[3].toLocaleString('fr-FR')}</td></tr><tr><td>Végétation moyenne</td><td>${v.counts[4].toLocaleString('fr-FR')}</td></tr><tr><td>Végétation haute</td><td>${v.counts[5].toLocaleString('fr-FR')}</td></tr></table>` +
    '<small>Canopée = végétation à plus de 2 m du sol, cellules de 2 m</small>';
}

// ---------- Ligne de vue ----------
const EYE = 1.7;
function computeLos() {
  const g = state.ground;
  if (!g) { los = null; $('measure-out').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; return; }
  if (!state.dsm) state.dsm = buildDsm(state.store, g);
  los = lineOfSight(state.dsm, pts[0], pts[1], EYE, EYE);
}
function losHtml() {
  const oz = state.store.origin[2];
  const head = los.visible ? '<b style="color:#3ddc84">Les deux points se voient</b>' : '<b style="color:#ff6b5e">Vue bloquée</b>';
  return `${head}<br>Distance ${fmtLen(los.distance)} en plan · ${fmtLen(los.distance3d)} en 3D<br>` +
    (los.visible ? `Dégagement minimal ${fmtM(los.margin, 1)} sous la ligne de vue`
      : `Obstacle à ${fmtLen(los.obstacle.dist)} de l'observateur, altitude ${fmtM((los.obstacle.z + oz), 1)} (dépasse la ligne de ${fmtM(los.obstacle.over, 1)})`);
}

// ---------- Écoulement de l'eau ----------
function computeFlow(p) {
  const g = state.ground;
  if (!g) { $('measure-out').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; return; }
  const f = flowOf(g), cx = Math.floor(p.x / g.cell) + g.N, cy = Math.floor(p.y / g.cell) + g.N;
  if (cx < 0 || cy < 0 || cx >= g.W || cy >= g.W) return;
  let k = cy * g.W + cx;
  if (Number.isNaN(g.z[k])) { flow = { none: true }; return; }
  const path = flowPath(f, k), basin = catchment(f, k), W = g.W, c = g.cell, oz = state.store.origin[2];
  const xyz = (q) => [((q % W) - g.N + 0.5) * c, (Math.floor(q / W) - g.N + 0.5) * c, g.z[q] + 0.6];
  const line = path.map((q) => (Number.isNaN(g.z[q]) ? null : xyz(q))).filter(Boolean);
  let len = 0;
  for (let i = 1; i < line.length; i++) len += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  const last = path[path.length - 1], end = Number.isNaN(g.z[last]) ? 'un plan d\'eau ou une zone sans sol' : 'le bord de la scène';
  const cells = new Float32Array(basin.count * 3);
  for (let i = 0; i < basin.count; i++) cells.set(xyz(basin.cells[i]), 3 * i);
  flow = { line, cells, n: basin.count, area: basin.count * c * c, length: len, drop: g.z[k] - (line.length ? line[line.length - 1][2] - 0.6 : g.z[k]), end, from: g.z[k] + oz, cell: c };
}
function flowHtml() {
  if (flow.none) return 'Pas de sol ici (plan d\'eau, bâtiment ou vide) : clique un point du terrain.';
  return `<b>Bassin amont ${fmtArea(flow.area)}</b> : l'eau qui passe ici vient de cette zone<br>` +
    `Vers l'aval : ${fmtLen(flow.length)} de parcours, ${fmtM(flow.drop, 1)} de descente depuis ${fmtM(flow.from, 0)}, jusqu'à ${flow.end}`;
}

// ---------- Visibilité ----------
function computeView(p) {
  const s = state.store, g = state.ground;
  if (!g) { $('measure-out').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; return; }
  if (!state.dsm) state.dsm = buildDsm(s, g);
  const gi = state.shown.idx[p.i], onSurface = [2, 6, 17].includes(s.cls[gi]); // sol, bâtiment, pont : on se place sur le point ; sinon au sol
  const base = onSurface ? p.z : groundZ(g, p.x, p.y), h = +$('view-h').value, radius = +$('view-r').value;
  const res = viewshed(state.dsm, p.x, p.y, base + h, radius), { cell, N, W, z } = state.dsm, list = [];
  for (let k = 0; k < res.vis.length; k++) if (res.vis[k]) list.push([((k % W) - N + 0.5) * cell, (Math.floor(k / W) - N + 0.5) * cell, z[k] + 0.4]);
  const cells = new Float32Array(list.length * 3);
  list.forEach((c, i) => cells.set(c, 3 * i));
  vshed = { cells, n: list.length, visible: res.visible, total: res.total, radius, h, cell, eye: base + h + s.origin[2] };
}

function showInfo(p) {
  const s = state.store, gi = state.shown.idx[p.i], [ox, oy, oz] = s.origin;
  const X = p.x + ox, Y = p.y + oy, Z = p.z + oz;
  const [lon, lat] = toWgs.forward([X, Y]);
  const gz = state.ground ? groundZ(state.ground, p.x, p.y) + oz : null;
  const [name, rgb] = classInfo(s.cls[gi]);
  $('pointinfo').innerHTML =
    `<div><i style="background:rgb(${rgb})"></i><b>${name}</b> <small>(classe ${s.cls[gi]})</small></div>` +
    `<table><tr><td>Altitude</td><td>${fmtM(Z, 2)}</td></tr>` +
    (gz != null ? `<tr><td>Hauteur / sol</td><td>${fmtM((Z - gz), 2)}</td></tr>` : '') +
    `<tr><td>Intensité</td><td>${s.inten[gi]}</td></tr>` +
    (s.hasRgb ? `<tr><td>RVB</td><td>${s.rgb[3 * gi]}, ${s.rgb[3 * gi + 1]}, ${s.rgb[3 * gi + 2]}</td></tr>` : '') +
    `<tr><td>WGS84</td><td>${fmtLL(lat, lon)}</td></tr><tr><td>Lambert-93</td><td>${X.toFixed(2)}, ${Y.toFixed(2)}</td></tr></table>`;
  $('pointinfo').hidden = false;
}

// ---------- Profil en long ----------
export function computeProfile(a, b, width) {
  const s = state.store, dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
  if (!s || L < 0.01) return { L, t: [], z: [], c: [] };
  const ux = dx / L, uy = dy / L, hw = width / 2, t = [], z = [], c = [];
  for (let i = 0; i < s.n; i++) {
    if (state.hidden.has(s.cls[i])) continue;
    const rx = s.pos[3 * i] - a.x, ry = s.pos[3 * i + 1] - a.y;
    const along = rx * ux + ry * uy;
    if (along < 0 || along > L || Math.abs(-rx * uy + ry * ux) > hw) continue;
    t.push(along); z.push(s.pos[3 * i + 2]); c.push(s.cls[i]);
  }
  return { L, t, z, c };
}

// Ligne du sol d'un profil : le point le plus bas (de préférence classé « sol ») dans chaque tranche de la longueur ; null si trop peu de points
export function groundLine(data, bins = 100) {
  const { L, t, z, c } = data;
  if (!t.length || L <= 0) return [];
  const best = new Array(bins).fill(null);
  for (let i = 0; i < t.length; i++) {
    const k = Math.min(bins - 1, Math.floor((t[i] / L) * bins)), isGround = c[i] === 2;
    const b = best[k];
    if (!b || (isGround && !b.g) || (isGround === b.g && z[i] < b.z)) best[k] = { t: t[i], z: z[i], g: isGround };
  }
  return best.filter(Boolean).map(({ t: tt, z: zz }) => ({ t: tt, z: zz }));
}
// Pente moyenne d'une ligne [{ t, z }] par régression linéaire : { percent, degrees } (positif = monte dans le sens du tracé), ou null
export function lineSlope(line) {
  const n = line.length;
  if (n < 2) return null;
  let st = 0, sz = 0, stt = 0, stz = 0;
  for (const p of line) { st += p.t; sz += p.z; stt += p.t * p.t; stz += p.t * p.z; }
  const den = n * stt - st * st;
  if (Math.abs(den) < 1e-9) return null;
  const k = (n * stz - st * sz) / den;
  return { percent: k * 100, degrees: (Math.atan(k) * 180) / Math.PI };
}
const fmtSlope = (s) => (s ? fmtSlopeU(s.percent) : '—');

let refProfile = null; // profil gardé pour comparaison : { L, line, slope }

const niceStep = (range, n) => {
  const raw = range / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
};

function drawProfile() {
  if (!profile) return;
  const cv = $('profile-canvas'), dpr = devicePixelRatio || 1;
  const { t, z, c } = profile.data, cur = groundLine(profile.data), L = Math.max(profile.data.L, refProfile ? refProfile.L : 0);
  const cssW = cv.parentElement.clientWidth - 24, mL = 46, mB = 24, mT = 8, mR = 10;
  let zmin = Infinity, zmax = -Infinity;
  for (const v of z) { if (v < zmin) zmin = v; if (v > zmax) zmax = v; }
  if (refProfile) for (const p of refProfile.line) { if (p.z < zmin) zmin = p.z; if (p.z > zmax) zmax = p.z; }
  if (!z.length) { zmin = 0; zmax = 1; }
  const pad = Math.max((zmax - zmin) * 0.05, 0.5); zmin -= pad; zmax += pad;
  const plotW = cssW - mL - mR;
  const plotH = $('profile-equal').checked ? Math.min(420, Math.max(80, (plotW * (zmax - zmin)) / Math.max(L, 1))) : 190;
  cv.style.width = cssW + 'px'; cv.style.height = plotH + mT + mB + 'px';
  cv.width = cssW * dpr; cv.height = (plotH + mT + mB) * dpr;
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  const css = getComputedStyle(document.documentElement);
  g.fillStyle = css.getPropertyValue('--surface-solid').trim() || '#1b1e25'; // fond plein derrière le graphique
  g.fillRect(0, 0, cssW, plotH + mT + mB);
  const fg = css.getPropertyValue('--muted').trim() || '#888', line = css.getPropertyValue('--border').trim() || '#444';
  const X = (v) => mL + (v / L) * plotW, Y = (v) => mT + (1 - (v - zmin) / (zmax - zmin)) * plotH;
  g.font = '11px system-ui, sans-serif'; g.fillStyle = fg; g.strokeStyle = line; g.lineWidth = 1;
  const sx = niceStep(L, 6), sy = niceStep(zmax - zmin, 4), oz = state.store.origin[2];
  g.textAlign = 'center';
  for (let v = 0; v <= L + 1e-6; v += sx) { g.beginPath(); g.moveTo(X(v), mT); g.lineTo(X(v), mT + plotH); g.stroke(); g.fillText(v >= 1000 ? (v / 1000).toFixed(1) + ' km' : v.toFixed(0) + ' m', X(v), mT + plotH + 15); }
  g.textAlign = 'right';
  for (let v = Math.ceil((zmin + oz) / sy) * sy; v <= zmax + oz; v += sy) { const yy = Y(v - oz); g.beginPath(); g.moveTo(mL, yy); g.lineTo(mL + plotW, yy); g.stroke(); g.fillText(v.toFixed(0), mL - 5, yy + 4); }
  const step = Math.max(1, Math.floor(t.length / 400000)); // sous-échantillonnage si le profil est énorme
  for (let i = 0; i < t.length; i += step) {
    const col = classInfo(c[i])[1];
    g.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
    g.fillRect(X(t[i]) - 1, Y(z[i]) - 1, 2, 2);
  }
  const stroke = (line, color, w) => { if (line.length < 2) return; g.strokeStyle = color; g.lineWidth = w; g.beginPath(); line.forEach((p, i) => (i ? g.lineTo(X(p.t), Y(p.z)) : g.moveTo(X(p.t), Y(p.z)))); g.stroke(); };
  if (refProfile) stroke(refProfile.line, '#ff9f1c', 2.5); // référence gardée : orange
  stroke(cur, '#38bdf8', 2); // sol du profil courant : bleu
  const slope = lineSlope(cur);
  $('profile-info').textContent = `${fmtLen(profile.data.L)} · ${t.length.toLocaleString('fr-FR')} points · pente moy. ${fmtSlope(slope)}${(() => { const m = maxGrade(cur); return m ? ` · pente max. ${Math.abs(m.percent).toFixed(0)} % à ${Math.round(m.at)} m` : ''; })()}` + (refProfile ? ` — référence : ${fmtLen(refProfile.L)}, pente ${fmtSlope(refProfile.slope)}` : '');
  $('profile-keep').textContent = refProfile ? 'Retirer la référence' : 'Garder pour comparer';
}

function openProfile() {
  const [a, b] = pts;
  profile = { a, b, data: computeProfile(a, b, +$('profile-width').value) };
  $('profile').hidden = false;
  drawProfile();
}

// ---------- Calques deck.gl ----------
function viewLayer(k) {
  if (tool !== 'view' || !vshed?.n) return [];
  return [new PointCloudLayer({ id: 'viewshed', data: { length: vshed.n, attributes: { getPosition: { value: vshed.cells, size: 3 } } }, getColor: [60, 230, 120, 170], pointSize: vshed.cell * 0.95, sizeUnits: 'common', material: false, modelMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], parameters: { depthCompare: 'always', depthWriteEnabled: false } })];
}
function flowLayers(k) {
  if (tool !== 'flow' || !flow || flow.none) return [];
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], noDepth = { depthCompare: 'always', depthWriteEnabled: false };
  return [
    new PointCloudLayer({ id: 'flow-basin', data: { length: flow.n, attributes: { getPosition: { value: flow.cells, size: 3 } } }, getColor: [30, 200, 220, 120], pointSize: flow.cell * 0.98, sizeUnits: 'common', material: false, modelMatrix: m, parameters: noDepth }),
    ...(flow.line.length > 1 ? [new PathLayer({ id: 'flow-line', data: [{ path: flow.line }], getPath: (d) => d.path, getColor: [30, 110, 255], getWidth: 4, widthUnits: 'pixels', modelMatrix: m, parameters: noDepth })] : []),
  ];
}
function losLayers() {
  if (tool !== 'los' || !los || pts.length !== 2) return [];
  const [a, b] = pts, E = (p) => [p.x, p.y, p.z + EYE], noDepth = { depthCompare: 'always', depthWriteEnabled: false };
  const o = los.obstacle, k = +$('zscale').value, m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
  const segs = o ? [{ path: [E(a), [o.x, o.y, los.eyeZ + (los.targetZ - los.eyeZ) * o.t]], c: [60, 220, 120] }, { path: [[o.x, o.y, los.eyeZ + (los.targetZ - los.eyeZ) * o.t], E(b)], c: [255, 90, 80] }]
    : [{ path: [E(a), E(b)], c: [60, 220, 120] }];
  return [
    new PathLayer({ id: 'los-line', data: segs, getPath: (d) => d.path, getColor: (d) => d.c, getWidth: 4, widthUnits: 'pixels', modelMatrix: m, parameters: noDepth }),
    ...(o ? [new ScatterplotLayer({ id: 'los-hit', data: [o], getPosition: (d) => [d.x, d.y, d.z], getFillColor: [255, 60, 50], getLineColor: [255, 255, 255], stroked: true, lineWidthUnits: 'pixels', getLineWidth: 2, radiusUnits: 'pixels', getRadius: 7, modelMatrix: m, parameters: noDepth })] : []),
  ];
}
function layers(k) {
  if (!pts.length) return [];
  const P = (p) => [p.x, p.y, p.z];
  const ring = isPoly() && pts.length > 2 ? [...pts, pts[0]] : pts;
  const labels = [];
  if (tool === 'dist') for (let i = 1; i < pts.length; i++) labels.push({ p: [(pts[i - 1].x + pts[i].x) / 2, (pts[i - 1].y + pts[i].y) / 2, (pts[i - 1].z + pts[i].z) / 2], text: fmtLen(d3(pts[i - 1], pts[i])) });
  if ((tool === 'area' || tool === 'slope' || tool === 'veg') && pts.length > 2) {
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cy = pts.reduce((s, p) => s + p.y, 0) / pts.length, cz = Math.max(...pts.map((p) => p.z));
    labels.push({ p: [cx, cy, cz], text: fmtArea(polygonArea(pts)) });
  }
  if (tool === 'los' && los) labels.push({ p: [(pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2, Math.max(pts[0].z, pts[1].z) + 2], text: los.visible ? `visible · ${fmtLen(los.distance)}` : `bloquée · ${fmtLen(los.distance)}` });
  if (tool === 'profile' && pts.length === 2) labels.push({ p: [(pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2, Math.max(pts[0].z, pts[1].z)], text: fmtLen(dh(pts[0], pts[1])) });
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
  const noDepth = { depthCompare: 'always', depthWriteEnabled: false }; // toujours visible, même derrière les points
  return [
    ...viewLayer(k),
    ...flowLayers(k),
    ...losLayers(),
    ...(ring.length > 1 ? [new PathLayer({ id: 'm-line', data: [{ path: ring.map(P) }], getPath: (d) => d.path, getColor: [255, 214, 64], getWidth: 3, widthUnits: 'pixels', modelMatrix: m, parameters: noDepth })] : []),
    new ScatterplotLayer({ id: 'm-pts', data: pts, getPosition: P, getFillColor: [255, 140, 0], getLineColor: [255, 255, 255], stroked: true, lineWidthUnits: 'pixels', getLineWidth: 2, radiusUnits: 'pixels', getRadius: 5, modelMatrix: m, parameters: noDepth }),
    ...(labels.length ? [new TextLayer({
      id: 'm-text', data: labels, getPosition: (d) => d.p, getText: (d) => d.text, getSize: 14, sizeUnits: 'pixels', getColor: [255, 255, 255], background: true,
      getBackgroundColor: [20, 22, 28, 215], backgroundPadding: [6, 3], getPixelOffset: [0, -16], fontFamily: 'system-ui, sans-serif', fontWeight: 600, characterSet: 'auto', modelMatrix: m, parameters: noDepth,
    })] : []),
  ];
}

// ---------- Interaction ----------
function setTool(t) {
  hist.clear();
  tool = t === tool ? null : t;
  if (tool) takeDraw('measure', () => { if (tool) setTool(tool); }); else dropDraw('measure'); // un seul outil de tracé à la fois
  pts = []; closed = false; profile = null; refProfile = null; vshed = null; los = null; flow = null; $('vol-ref').value = '';
  $('profile').hidden = true; $('pointinfo').hidden = true;
  document.querySelectorAll('#tools [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
  document.body.classList.toggle('measuring', !!tool); // curseur en croix pendant une mesure (voir style.css)
  updateOut();
  hooks.refresh();
}

export const isMeasuring = () => !!tool;
// Mesure en cours (distance ou polygone) : points relatifs, à convertir par l'appelant
export const getMeasure = () => (tool && (tool === 'dist' || isPoly()) && pts.length ? { tool, pts: pts.map((p) => ({ x: p.x, y: p.y, z: p.z })), closed } : null);
export function setMeasure(m) {
  if (!m || !m.pts?.length) return;
  if (tool !== m.tool) setTool(m.tool);
  pts = m.pts.map((p) => ({ ...p })); closed = !!m.closed; updateOut(); hooks.refresh();
}

export function resetMeasure() {
  if (tool || pts.length) setTool(tool);
  tool = null; pts = []; closed = false; profile = null; refProfile = null; vshed = null; los = null; flow = null; state.dsm = null;
  document.querySelectorAll('#tools [data-tool]').forEach((b) => b.classList.remove('active'));
  document.body.classList.remove('measuring');
  $('profile').hidden = true; $('pointinfo').hidden = true;
  updateOut();
}

function onPick(p) {
  hist.added();
  if (tool === 'info') { pts = [p]; showInfo(p); }
  else if (tool === 'dist') pts.push(p);
  else if (isPoly()) { if (closed) { pts = []; closed = false; $('vol-ref').value = ''; } pts.push(p); }
  else if (tool === 'view') { pts = [p]; computeView(p); }
  else if (tool === 'flow') { pts = [p]; computeFlow(p); }
  else if (tool === 'los') { if (pts.length >= 2) { pts = []; los = null; } pts.push(p); if (pts.length === 2) computeLos(); }
  else if (tool === 'profile') { if (pts.length >= 2) { pts = []; profile = null; $('profile').hidden = true; } pts.push(p); if (pts.length === 2) openProfile(); }
  updateOut();
  hooks.refresh();
}

export function initMeasure() {
  hooks.layerProviders.push(layers);
  document.querySelectorAll('#tools [data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  $('m-clear').onclick = () => { hist.clear(); pts = []; closed = false; profile = null; vshed = null; los = null; flow = null; $('vol-ref').value = ''; $('profile').hidden = true; $('pointinfo').hidden = true; updateOut(); hooks.refresh(); };
  $('m-done').onclick = () => { closed = true; updateOut(); };
  $('vol-ref').oninput = () => { if (tool === 'volume' && closed) updateOut(); };
  for (const id of ['view-h', 'view-r']) $(id).onchange = () => { if (tool === 'view' && pts.length) { computeView(pts[0]); updateOut(); hooks.refresh(); } };

  // clic = appui et relâchement presque au même endroit (sinon c'est une rotation de caméra)
  let down = null;
  const v = $('viewer');
  v.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  v.addEventListener('pointerup', (e) => {
    if (!tool || !down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t;
    down = null;
    if (moved > 5 || dt > 600) return;
    const p = pickPoint(e.clientX, e.clientY);
    if (p) onPick(p);
    else $('measure-out').textContent = 'Aucun point sous le curseur : clique plus près du nuage.';
  });
  v.addEventListener('dblclick', () => {
    if (isPoly() && pts.length > 3) { pts.pop(); closed = true; updateOut(); hooks.refresh(); } // le 2e clic du double-clic a ajouté un doublon
  });
  addEventListener('keydown', (e) => {
    if (!tool || e.target.matches('input, select, textarea')) return;
    const act = undoKey(e);
    if (act === 'undo') { hist.undo(pts); closed = false; los = null; if (tool === 'profile') { profile = null; $('profile').hidden = true; } updateOut(); hooks.refresh(); e.preventDefault(); }
    else if (act === 'redo') { if (hist.redo(pts)) { if (tool === 'los' && pts.length === 2) computeLos(); if (tool === 'profile' && pts.length === 2) openProfile(); updateOut(); hooks.refresh(); } e.preventDefault(); }
    else if (e.key === 'Enter' && isPoly() && pts.length > 2) { closed = true; updateOut(); }
    else if (e.key === 'Escape') setTool(tool);
  });

  // Panneau du profil
  $('profile-close').onclick = () => { $('profile').hidden = true; profile = null; };
  $('profile-keep').onclick = () => {
    if (!profile) return;
    if (refProfile) refProfile = null;
    else { const line = groundLine(profile.data); refProfile = { L: profile.data.L, line, slope: lineSlope(line) }; }
    drawProfile();
  };
  $('profile-width').oninput = () => { $('pw').textContent = $('profile-width').value + ' m'; if (profile && pts.length === 2) openProfile(); };
  $('profile-equal').onchange = drawProfile;
  addEventListener('resize', drawProfile);
  updateOut();
}
