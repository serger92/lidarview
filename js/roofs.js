// Toits : pente, orientation, surface réelle et exposition solaire de chaque bâtiment, d'après les points « bâtiment » du nuage.
import { ScatterplotLayer } from 'deck.gl';
import { $, esc } from './util.js';
import { state, hooks } from './state.js';
import { groundZ } from './ground.js';
import { listBuildings, selectInRing, buildingHeight } from './building.js';
import { ensureBuildings } from './vectors.js';
import { pointInRing, ringBox } from './geom.js';
import { fmtM, fmtArea } from './units.js';
import { focusView } from './render.js';
import { cardinal } from './walk.js';

const FLAT = 7, STEEP = 60; // °, en dessous : toit plat ; au-dessus : mur ou arête (ignoré)
export const OPT = { tilt: 35, az: 180 }; // inclinaison et orientation de référence pour le solaire (France métropolitaine, plein sud)

// Pente (°) et orientation de la descente (azimut en °, depuis le nord) d'après le gradient d'altitude (dz/dx est, dz/dy nord)
export function slopeAspect(dzdx, dzdy) {
  const slope = (Math.atan(Math.hypot(dzdx, dzdy)) * 180) / Math.PI;
  const aspect = slope < 0.01 ? null : ((Math.atan2(-dzdx, -dzdy) * 180) / Math.PI + 360) % 360;
  return { slope, aspect };
}

// Exposition solaire relative (0..1) d'un pan : cosinus de l'angle entre sa normale et celle du pan idéal (plein sud, 35°). Un toit plat vaut cos 35° ≈ 0,82.
export function solarFactor(slope, aspect) {
  const t = (slope * Math.PI) / 180, a = aspect == null ? 0 : (aspect * Math.PI) / 180, t0 = (OPT.tilt * Math.PI) / 180, a0 = (OPT.az * Math.PI) / 180;
  const n = [Math.sin(t) * Math.sin(a), Math.sin(t) * Math.cos(a), Math.cos(t)], o = [Math.sin(t0) * Math.sin(a0), Math.sin(t0) * Math.cos(a0), Math.cos(t0)];
  return Math.max(0, n[0] * o[0] + n[1] * o[1] + n[2] * o[2]);
}

// Analyse d'un bâtiment : pts = { x, y, z } (tableaux de même longueur, mètres). Grille de 1 m, altitude moyenne par cellule, gradient de Sobel 3×3.
// Renvoie { kind, slope, aspect, flat, area, roofArea, goodArea, cells } ou null (trop peu de données).
export function analyzeRoof(pts, cell = 1) {
  const { x, y, z } = pts, n = x.length;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { if (x[i] < x0) x0 = x[i]; if (x[i] > x1) x1 = x[i]; if (y[i] < y0) y0 = y[i]; if (y[i] > y1) y1 = y[i]; }
  const W = Math.floor((x1 - x0) / cell) + 3, H = Math.floor((y1 - y0) / cell) + 3;
  if (W * H > 4e6) return null;
  const sum = new Float32Array(W * H), cnt = new Uint16Array(W * H);
  for (let i = 0; i < n; i++) { const k = (Math.floor((y[i] - y0) / cell) + 1) * W + Math.floor((x[i] - x0) / cell) + 1; sum[k] += z[i]; cnt[k]++; }
  const zz = (k) => sum[k] / cnt[k];
  let used = 0; for (let k = 0; k < cnt.length; k++) if (cnt[k]) used++;
  const hist = new Float64Array(8), cells = [];
  let flatA = 0, slopedA = 0, roofArea = 0, goodArea = 0, edge = 0, inner = 0, sumSlope = [], vx = 0, vy = 0;
  const cellA = cell * cell;
  for (let cy = 1; cy < H - 1; cy++) for (let cx = 1; cx < W - 1; cx++) {
    const k = cy * W + cx; if (!cnt[k]) continue;
    const nb = [k - W - 1, k - W, k - W + 1, k - 1, k + 1, k + W - 1, k + W, k + W + 1];
    if (nb.some((q) => !cnt[q])) { edge++; continue; } // bord du toit : pente non mesurée, surface extrapolée ci-dessous
    const dzdx = ((zz(nb[2]) + 2 * zz(nb[4]) + zz(nb[7])) - (zz(nb[0]) + 2 * zz(nb[3]) + zz(nb[5]))) / (8 * cell);
    const dzdy = ((zz(nb[5]) + 2 * zz(nb[6]) + zz(nb[7])) - (zz(nb[0]) + 2 * zz(nb[1]) + zz(nb[2]))) / (8 * cell);
    const { slope, aspect } = slopeAspect(dzdx, dzdy);
    if (slope > STEEP) { edge++; continue; }
    inner++;
    const a = cellA / Math.cos((slope * Math.PI) / 180), f = solarFactor(slope < FLAT ? 0 : slope, slope < FLAT ? null : aspect);
    roofArea += a; if (f >= 0.75) goodArea += a;
    if (slope < FLAT) flatA += a;
    else { slopedA += a; hist[Math.round(aspect / 45) % 8] += a; sumSlope.push(slope); vx += a * Math.sin((aspect * Math.PI) / 180); vy += a * Math.cos((aspect * Math.PI) / 180); }
    cells.push({ x: x0 + (cx - 0.5) * cell, y: y0 + (cy - 0.5) * cell, z: zz(k), asp: slope < FLAT ? null : aspect, slope, f });
  }
  if (cells.length < 4) return null;
  const grow = (inner + edge) / inner; roofArea *= grow; goodArea *= grow; // les cellules de bord prennent la pente moyenne des cellules intérieures
  const total = flatA + slopedA;
  let kind = 'flat', slope = 0, aspect = null;
  if (flatA / total < 0.7) {
    const sig = Array.from(hist, (v) => v / slopedA >= 0.18);
    let groups = 0; for (let i = 0; i < 8; i++) if (sig[i] && !sig[(i + 7) % 8]) groups++;
    if (sig.every(Boolean)) groups = 3;
    kind = groups <= 1 ? 'mono' : groups === 2 ? 'gable' : 'multi';
    sumSlope.sort((a, b) => a - b); slope = sumSlope[Math.floor(sumSlope.length / 2)];
    aspect = kind === 'mono' ? ((Math.atan2(vx, vy) * 180) / Math.PI + 360) % 360 : null; // orientation principale seulement pour un pan unique
    if (kind !== 'mono') { let b = 0; for (let i = 1; i < 8; i++) if (hist[i] > hist[b]) b = i; aspect = b * 45; }
  }
  return { kind, slope, aspect, flat: flatA / total, area: used * cellA, roofArea, goodArea, cells };
}

// Analyse d'un ensemble d'indices de points : { ...analyzeRoof, cx, cy, height, roof } ou null
function analyzeSet(s, idx, cx, cy, height, roof) {
  const n = idx.length, x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n);
  for (let j = 0; j < n; j++) { const i = idx[j]; x[j] = s.pos[3 * i]; y[j] = s.pos[3 * i + 1]; z[j] = s.pos[3 * i + 2]; }
  const r = analyzeRoof({ x, y, z }); return r ? { ...r, cx, cy, height, roof } : null;
}

// Toutes les analyses d'un nuage. Avec des emprises (BD TOPO, anneaux en coordonnées relatives, { ring, usage, etages }), chaque bâtiment est analysé séparément,
// même mitoyen ; les composantes connexes non couvertes par une emprise (constructions récentes) sont ajoutées. Sans emprises : composantes connexes seules.
export function analyzeAll(s, groundAt, minArea = 20, footprints = null) {
  const out = [], comps = listBuildings(s, groundAt, 30, minArea);
  if (footprints?.length) {
    const boxes = footprints.map((f) => (f.bb ??= ringBox(f.ring)));
    for (const f of footprints) {
      const sel = selectInRing(s, f.ring); if (sel.indices.length < 30 || sel.area < minArea) continue;
      let cx = 0, cy = 0; for (const [px, py] of f.ring) { cx += px; cy += py; } cx /= f.ring.length; cy /= f.ring.length;
      const zs = [], gs = [], step = Math.max(1, Math.floor(sel.indices.length / 400));
      for (let o = 0; o < sel.indices.length; o += step) { const i = sel.indices[o]; zs.push(s.pos[3 * i + 2]); gs.push(groundAt(s.pos[3 * i], s.pos[3 * i + 1])); }
      const { roof, height } = buildingHeight(zs, gs), r = analyzeSet(s, sel.indices, cx, cy, height, roof); if (!r) continue;
      out.push({ ...r, usage: f.usage || null, etages: f.etages ?? null, footprint: true });
    }
    for (const b of comps) { // construction absente de la BD TOPO ?
      const step = Math.max(1, Math.floor(b.idx.length / 60)); let inside = 0, tot = 0;
      for (let o = 0; o < b.idx.length; o += step) { // plus de la moitié des points déjà couverts par une emprise : bâtiment déjà analysé
        const x = s.pos[3 * b.idx[o]], y = s.pos[3 * b.idx[o] + 1]; tot++;
        if (footprints.some((f, k) => x >= boxes[k][0] && x <= boxes[k][2] && y >= boxes[k][1] && y <= boxes[k][3] && pointInRing(x, y, f.ring))) inside++;
      }
      if (inside / tot > 0.5) continue;
      const r = analyzeSet(s, b.idx, b.cx, b.cy, b.height, b.roof); if (r) out.push({ ...r, usage: null, etages: null, footprint: false });
    }
    return out;
  }
  for (const b of comps) { const r = analyzeSet(s, b.idx, b.cx, b.cy, b.height, b.roof); if (r) out.push({ ...r, usage: null, etages: null, footprint: false }); }
  return out;
}

// ---------- Interface ----------
export const KINDS = { flat: 'Toit plat', mono: 'Un pan', gable: 'Deux pans', multi: 'Plusieurs pans' };
const SORTS = { goodArea: 'Surface bien exposée', roofArea: 'Surface de toit', slope: 'Pente' };
let list = [], sort = 'goodArea', fromTopo = false;
const aspColor = (a) => { const h = a / 360; const c = (n) => Math.round(127 + 128 * Math.cos(2 * Math.PI * (h + n))); return [c(0), c(2 / 3), c(1 / 3), 230]; };
const goodColor = (f) => { const t = Math.max(0, Math.min(1, (f - 0.4) / 0.6)); return [Math.round(220 * (1 - t) + 40 * t), Math.round(60 * (1 - t) + 200 * t), 60, 230]; };

function render() {
  const s = state.store; if (!s) return;
  const n = list.length;
  const by = {}; for (const r of list) by[r.kind] = (by[r.kind] || 0) + 1;
  const tot = list.reduce((p, r) => p + r.roofArea, 0), good = list.reduce((p, r) => p + r.goodArea, 0);
  $('ro-info').textContent = n ? `${n} bâtiments${fromTopo ? ` (${list.filter((r) => r.footprint).length} séparés d'après la BD TOPO)` : ''} · toits ${fmtArea(tot)} · bien exposés ${fmtArea(good)} (${Math.round((100 * good) / (tot || 1))} %) · ${Object.entries(by).map(([k, v]) => `${KINDS[k]} ${v}`).join(', ')}` : 'Aucun bâtiment analysable dans cette scène.';
  const top = [...list].sort((a, b) => b[sort] - a[sort]).slice(0, 15);
  $('ro-table').innerHTML = n ? '<tr><th>Type</th><th>Pente</th><th>Orient.</th><th>Surface</th><th>Exposée</th></tr>' + top.map((r, i) => `<tr data-i="${i}"><td>${KINDS[r.kind]}${r.usage ? `<br><small>${esc(r.usage)}${r.etages ? ' · ' + esc(r.etages) + ' ét.' : ''}</small>` : ''}</td><td>${r.kind === 'flat' ? '—' : Math.round(r.slope) + '°'}</td><td>${r.aspect == null ? '—' : cardinal(r.aspect)}</td><td>${fmtArea(r.roofArea)}</td><td>${fmtArea(r.goodArea)}</td></tr>`).join('') : '';
  $('ro-table').classList.add('ro-table');
  for (const tr of $('ro-table').querySelectorAll('tr[data-i]')) tr.onclick = () => { const r = top[+tr.dataset.i]; focusView({ x: r.cx, y: r.cy, z: r.roof }); };
}

function go() {
  const s = state.store, g = state.ground;
  if (!s || !g) { $('ro-info').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; return; }
  $('ro-info').textContent = 'Calcul…';
  const token = state.loadToken, [ox, oy] = s.origin;
  ensureBuildings().then((raw) => {
    if (token !== state.loadToken) return;
    const fp = raw ? raw.map((b) => ({ ring: b.ring.map(([x, y]) => [x - ox, y - oy]), usage: b.usage, etages: b.etages })) : null;
    setTimeout(() => { list = analyzeAll(s, (x, y) => groundZ(g, x, y), 20, fp); fromTopo = !!fp?.length; render(); hooks.render(); }, 30);
  });
}

function layers(k) {
  if (!list.length || !$('ro-show').checked) return [];
  const mode = $('ro-color').value, data = [];
  for (const r of list) for (const c of r.cells) { data.push(c); if (data.length >= 120000) break; }
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
  return [new ScatterplotLayer({ id: 'roofs', data, getPosition: (c) => [c.x, c.y, c.z + 0.15], getFillColor: (c) => (mode === 'solar' ? goodColor(c.f) : c.asp == null ? [150, 160, 175, 230] : aspColor(c.asp)), radiusUnits: 'meters', getRadius: 0.55, modelMatrix: m, updateTriggers: { getFillColor: mode }, parameters: { depthCompare: 'less-equal' } })];
}

export function resetRoofs() { list = []; if ($('ro-info')) { $('ro-info').textContent = ''; $('ro-table').innerHTML = ''; } }
export function initRoofs() {
  hooks.layerProviders.push(layers);
  $('ro-go').onclick = go;
  $('ro-show').onchange = () => hooks.render();
  $('ro-color').onchange = () => hooks.render();
  $('ro-sort').onchange = () => { sort = $('ro-sort').value; render(); };
}
export { SORTS };
