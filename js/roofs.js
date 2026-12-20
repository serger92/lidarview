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
import { toWgs } from './geo.js';
import { sunPosition } from './sun.js';
import { buildDsm, sunHoursOwn } from './shadow.js';
import { optimalIrradiation, ghiFromLatitude, roofYield, meanFactor, shadeFactor, annualGhi, GOOD_F, simulateRoof, savings, monthlyGhi, monthlyShares, tiltMean, monthlyYield, roofOwners, roofMean, effectiveCover } from './solarcore.js';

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
    roofArea += a; if (f >= GOOD_F) goodArea += a;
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
const SORTS = { goodArea: 'Surface bien exposée', roofArea: 'Surface de toit', slope: 'Pente', kwh: 'Production estimée' };
const MAX_CELLS = 120000, GHI_TIMEOUT = 12000, DSM_MAX = 2e6; // cellules affichées ; délai de la mesure d'irradiation (ms) ; taille de grille au-delà de laquelle les ombres ne sont pas calculées
let list = [], cellData = [], sort = 'goodArea', fromTopo = false;
let run = 0; // numéro de l'analyse en cours : toute réponse tardive (irradiation, ombres) d'une analyse précédente est ignorée
let irr = null; // { ghi (kWh/m²/an, horizontale), measured, months (12 totaux kWh/m² mesurés, ou null) } de la scène analysée
let sel = null, selTick = 0, lat0 = 46.5; // toit simulé (objet de list : insensible au tri du tableau) ; compteur de surlignage ; latitude de la scène
let shaded = 'wait'; // ombres des masques proches : 'wait' (calcul à venir ou en cours), 'done' (intégrées à la production), 'big' (scène trop étendue), 'none' (calcul impossible)
const ghiCache = new Map(); // « lat,lon,année » → { ghi, months } mesurés (une seule requête par lieu ; les mois servent à la simulation par toit)
const aspColor = (a) => { const h = a / 360; const c = (n) => Math.round(127 + 128 * Math.cos(2 * Math.PI * (h + n))); return [c(0), c(2 / 3), c(1 / 3), 230]; };
const goodColor = (f) => { const t = Math.max(0, Math.min(1, (f - 0.4) / 0.6)); return [Math.round(220 * (1 - t) + 40 * t), Math.round(60 * (1 - t) + 200 * t), 60, 230]; };
const live = (my, token) => my === run && token === state.loadToken;
const fmtInt = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, '\u202f');

// Puissance et production de chaque toit d'après l'irradiation courante et son ombrage
function applyYield() {
  const hOpt = optimalIrradiation(irr.ghi);
  for (const r of list) Object.assign(r, roofYield(r, hOpt));
}

// Irradiation horizontale mesurée sur la dernière année civile complète : { ghi (kWh/m²/an), months (12 totaux kWh/m² ou null) }, ou null (réseau, délai dépassé, année incomplète)
async function fetchGhi(lat, lon) {
  const y = new Date().getUTCFullYear() - 1, la = lat.toFixed(2), lo = lon.toFixed(2), key = `${la},${lo},${y}`;
  if (ghiCache.has(key)) return ghiCache.get(key);
  try {
    const r = await fetch(`https://archive-api.open-meteo.com/v1/archive?latitude=${la}&longitude=${lo}&start_date=${y}-01-01&end_date=${y}-12-31&daily=shortwave_radiation_sum&timezone=UTC`, { signal: AbortSignal.timeout(GHI_TIMEOUT) });
    if (!r.ok) return null;
    const d = (await r.json())?.daily, ghi = annualGhi(d?.shortwave_radiation_sum);
    if (ghi == null) return null;
    const v = { ghi, months: monthlyGhi(d.time, d.shortwave_radiation_sum) };
    ghiCache.set(key, v); return v;
  } catch { return null; }
}

// Ombres des masques proches (voisins, arbres, relief) : journée d'équinoxe, une position du soleil par heure, pondérée par le sinus de sa hauteur
// (un soleil bas apporte peu d'énergie). Une position par pas de temps : l'interface reste réactive. La grille du DSM est celle du sol (cellules de 4 m).
async function computeShade(my, token, lat, lon) {
  const s = state.store, g = state.ground;
  if (!s || !g) return;
  if (g.W * g.W > DSM_MAX) { shaded = 'big'; render(); return; }
  const dsm = state.dsm || (state.dsm = buildDsm(s, g)), suns = [], y = new Date().getUTCFullYear();
  for (let h = 4; h <= 20; h++) { const p = sunPosition(Date.UTC(y, 2, 20, h), lat, lon); if (p.elevation > 0.5) suns.push({ ...p, hours: Math.sin((p.elevation * Math.PI) / 180) }); }
  const max = suns.reduce((a, q) => a + q.hours, 0), total = new Float32Array(dsm.W * dsm.W);
  if (!(max > 0)) { shaded = 'none'; render(); return; }
  const owner = roofOwners(list, dsm); // un toit ne se fait pas d'ombre à lui-même : sa perte d'orientation est déjà dans le facteur géométrique
  for (const q of suns) {
    await new Promise((r) => setTimeout(r, 0));
    if (!live(my, token)) return;
    const part = sunHoursOwn(dsm, [q], owner); for (let k = 0; k < total.length; k++) total[k] += part[k];
  }
  list.forEach((r, i) => { const m = roofMean(r.cells, dsm, total, owner, i + 1); r.shade = m == null ? 1 : shadeFactor(m, max); }); // moyenne sur les cellules du DSM que le toit possède
  shaded = 'done'; applyYield(); render();
}

function render() {
  const s = state.store; if (!s) return;
  const n = list.length;
  const by = {}; for (const r of list) by[r.kind] = (by[r.kind] || 0) + 1;
  const tot = list.reduce((p, r) => p + r.roofArea, 0), good = list.reduce((p, r) => p + r.goodArea, 0);
  const kwh = list.reduce((p, r) => p + (r.kwh || 0), 0), kwp = list.reduce((p, r) => p + (r.kwp || 0), 0), mwh = kwh / 1000;
  const solar = n && irr ? ` · potentiel solaire ≈ ${mwh < 100 ? mwh.toFixed(1) : fmtInt(mwh)} MWh/an (${fmtInt(kwp)} kWc) si la moitié des toits est équipée · irradiation ${Math.round(irr.ghi)} kWh/m²/an ${irr.measured ? '(mesurée par Open-Meteo)' : '(estimée d\'après la latitude)'}${shaded === 'done' ? ' · ombres voisines prises en compte' : ''} · estimation indicative` : '';
  $('ro-info').textContent = n ? `${n} bâtiments${fromTopo ? ` (${list.filter((r) => r.footprint).length} séparés d'après la BD TOPO)` : ''} · toits ${fmtArea(tot)} · bien exposés ${fmtArea(good)} (${Math.round((100 * good) / (tot || 1))} %) · ${Object.entries(by).map(([k, v]) => `${KINDS[k]} ${v}`).join(', ')}${solar}` : 'Aucun bâtiment analysable dans cette scène.';
  const top = [...list].sort((a, b) => b[sort] - a[sort]).slice(0, 15);
  $('ro-table').innerHTML = n ? '<tr><th>Type</th><th>Pente</th><th>Orient.</th><th>Surface</th><th>Exposée</th><th>kWh/an</th></tr>' + top.map((r, i) => `<tr data-i="${i}"${r === sel ? ' class="ro-sel"' : ''}><td>${KINDS[r.kind]}${r.usage ? `<br><small>${esc(r.usage)}${r.etages ? ' · ' + esc(r.etages) + ' ét.' : ''}</small>` : ''}</td><td>${r.kind === 'flat' ? '—' : Math.round(r.slope) + '°'}</td><td>${r.aspect == null ? '—' : cardinal(r.aspect)}</td><td>${fmtArea(r.roofArea)}</td><td>${fmtArea(r.goodArea)}</td><td>${r.kwh == null ? '—' : fmtInt(r.kwh)}</td></tr>`).join('') : '';
  $('ro-table').classList.add('ro-table');
  for (const tr of $('ro-table').querySelectorAll('tr[data-i]')) tr.onclick = () => { const r = top[+tr.dataset.i]; focusView({ x: r.cx, y: r.cy, z: r.roof }); select(r); };
  renderSim();
}

// ---------- Simulation solaire du toit choisi ----------
const SIM_KEY = 'roofSim', MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const num = (id, def, lo, hi) => { const v = parseFloat(String($(id).value).replace(',', '.')); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def; };
const simOpts = () => ({ cover: num('ro-sim-cover', 50, 10, 100) / 100, wm2: num('ro-sim-wm2', 200, 50, 300), pr: num('ro-sim-pr', 80, 30, 100) / 100, good: $('ro-sim-good').checked,
  price: num('ro-sim-price', 0.2, 0, 5), self: num('ro-sim-self', 40, 0, 100) / 100, feed: num('ro-sim-feed', 0.04, 0, 5) });
let cellsMemo = { tick: -1, good: false, cells: [] }; // cellules du toit simulé : même tableau tant que rien ne change (deck ne reconstruit pas le calque)
function simCells(r, good) {
  if (cellsMemo.tick !== selTick || cellsMemo.good !== good) cellsMemo = { tick: selTick, good, cells: good ? r.cells.filter((c) => c.f >= GOOD_F) : r.cells };
  return cellsMemo.cells;
}

// Ouvre la fiche pour un toit (ou la ferme : r = null) ; le tableau est redessiné pour marquer la ligne, la scène pour surligner le toit
function select(r) { sel = r; selTick++; render(); hooks.render(); if (r) $('ro-sim')?.scrollIntoView?.({ block: 'nearest' }); }

// Histogramme SVG des 12 mois : valeur au survol (title), initiale du mois sous chaque barre
function monthChart(v) {
  const max = Math.max(1e-9, ...v), bw = 20, H = 64;
  const bars = v.map((x, m) => { const h = (x / max) * (H - 10), X = m * bw; return `<g><title>${MONTHS[m]} : ${fmtInt(x)} kWh</title><rect x="${X}" y="0" width="${bw}" height="${H + 12}" fill="transparent"/><rect x="${X + 2}" y="${(H - h).toFixed(1)}" width="${bw - 4}" height="${h.toFixed(1)}" rx="2" fill="var(--accent)"/><text x="${X + bw / 2}" y="${H + 10}" text-anchor="middle" font-size="8" fill="currentColor" opacity=".7">${MONTHS[m][0]}</text></g>`; }).join('');
  return `<svg viewBox="0 0 ${12 * bw} ${H + 12}" width="100%" role="img" aria-label="Production mois par mois">${bars}</svg><small>Mois le plus faible : ${fmtInt(Math.min(...v))} kWh · mois le plus fort : ${fmtInt(max)} kWh</small>`;
}

// Fiche du toit choisi : recalculée à chaque réglage et à chaque mise à jour de l'irradiation ou des ombres (aucune nouvelle analyse)
function renderSim() {
  const box = $('ro-sim'); if (!box) return;
  if (!sel || !irr || !list.includes(sel)) { if (sel) { sel = null; selTick++; } box.hidden = true; return; }
  box.hidden = false;
  const o = simOpts(), cells = simCells(sel, o.good), none = !(sel.roofArea > 0) || !cells.length || (o.good && !(sel.goodArea > 0));
  const cover = none ? o.cover : effectiveCover(o.cover, sel.roofArea, sel.goodArea, o.good); // part du toit entier ; l'option « bien exposée » ne fait que cantonner les panneaux
  const r = simulateRoof({ area: none ? 0 : sel.roofArea, f: o.good ? meanFactor(cells) : sel.fMean, shade: sel.shade }, optimalIrradiation(irr.ghi), { ...o, cover }), e = savings(r.kwh, o);
  const t = tiltMean(cells), months = monthlyYield(r.kwh, irr.months || monthlyShares(lat0), lat0, t.cosT, t.south);
  $('ro-sim-cover-v').textContent = `${Math.round(cover * 100)} %`; // part effective : plafonnée à la partie bien exposée
  $('ro-sim-title').innerHTML = `<span>${KINDS[sel.kind]}</span><span> · ${fmtArea(sel.roofArea)}${sel.kind === 'flat' ? '' : ` · ${Math.round(sel.slope)}°`}${sel.aspect == null ? '' : ` · ${cardinal(sel.aspect)}`}</span>`;
  const row = (k, v) => `<tr><td>${k}</td><td>${v}</td></tr>`;
  $('ro-sim-out').innerHTML = row('Surface équipée', fmtArea(r.used)) + row('Puissance', `${r.kwp < 100 ? r.kwp.toFixed(1) : fmtInt(r.kwp)} kWc`)
    + row('Panneaux (indicatif)', `≈ ${fmtInt(r.panels)} × ${Math.round(r.panelWp)} Wc`) + row('Production annuelle', `${fmtInt(r.kwh)} kWh/an`)
    + row('Production spécifique', `${fmtInt(r.specific)} kWh/kWc`)
    + row('Économie + revente (ordre de grandeur)', `≈ ${fmtInt(e.total)} €/an (économie ${fmtInt(e.saved)} + revente ${fmtInt(e.sold)})`)
    + row('Foyers équivalents (repère)', `≈ ${r.homes < 10 ? r.homes.toFixed(1) : fmtInt(r.homes)}`);
  $('ro-sim-chart').innerHTML = none ? '' : monthChart(months);
  $('ro-sim-note').innerHTML = [none ? 'Aucune partie bien exposée sur ce toit.' : '', irr.measured ? 'Irradiation mesurée par Open-Meteo.' : 'Irradiation estimée d\'après la latitude.',
    irr.months ? 'Répartition mensuelle mesurée, corrigée de l\'inclinaison du toit.' : 'Répartition mensuelle estimée d\'après la latitude, corrigée de l\'inclinaison du toit.',
    shaded === 'done' ? 'Ombres voisines prises en compte.' : shaded === 'big' ? 'Ombres voisines non calculées (scène trop étendue).' : shaded === 'none' ? 'Ombres voisines non calculées.' : 'Ombres voisines pas encore calculées.'].filter(Boolean).map((x) => `<span>${x}</span>`).join(' ');
}

function initSim() {
  if (!$('ro-sim')) return;
  try { // prix et partage autoconsommation / revente : mémorisés d'une session à l'autre
    const m = JSON.parse(localStorage.getItem(SIM_KEY) || '{}');
    for (const [id, k] of [['ro-sim-price', 'price'], ['ro-sim-self', 'self'], ['ro-sim-feed', 'feed']]) if (Number.isFinite(m[k]) && m[k] >= 0) $(id).value = m[k];
  } catch { /* stockage indisponible ou valeur illisible */ }
  const save = () => { const o = simOpts(); try { localStorage.setItem(SIM_KEY, JSON.stringify({ price: o.price, self: Math.round(o.self * 100), feed: o.feed })); } catch { /* stockage indisponible */ } };
  for (const id of ['ro-sim-cover', 'ro-sim-wm2', 'ro-sim-pr', 'ro-sim-price', 'ro-sim-self', 'ro-sim-feed']) $(id).oninput = () => { renderSim(); if (/price|self|feed/.test(id)) save(); };
  $('ro-sim-good').onchange = () => { selTick++; renderSim(); hooks.render(); };
  $('ro-sim-close').onclick = () => select(null);
}

function go() {
  const s = state.store, g = state.ground;
  if (!s || !g) { $('ro-info').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; return; }
  $('ro-info').textContent = 'Calcul…';
  sel = null; selTick++; renderSim(); // la fiche désigne un toit de l'analyse précédente
  const token = state.loadToken, my = ++run, [ox, oy] = s.origin;
  ensureBuildings().then((raw) => {
    if (!live(my, token)) return;
    const fp = raw ? raw.map((b) => ({ ring: b.ring.map(([x, y]) => [x - ox, y - oy]), usage: b.usage, etages: b.etages })) : null;
    setTimeout(() => {
      if (!live(my, token)) return; // autre scène chargée ou analyse relancée entre-temps
      list = analyzeAll(s, (x, y) => groundZ(g, x, y), 20, fp); fromTopo = !!fp?.length;
      cellData = [];
      fill: for (const r of list) for (const c of r.cells) { if (cellData.length >= MAX_CELLS) break fill; cellData.push(c); }
      const [lon, lat] = toWgs.forward([ox, oy]); lat0 = lat; // proj4 : [longitude, latitude]
      for (const r of list) { r.fMean = meanFactor(r.cells); r.shade = 1; }
      irr = { ghi: ghiFromLatitude(lat), measured: false, months: null }; shaded = 'wait'; // repli immédiat, remplacé par la mesure si elle arrive
      applyYield(); render(); hooks.render();
      if (!list.length) return;
      fetchGhi(lat, lon).then((v) => { if (v == null || !live(my, token)) return; irr = { ghi: v.ghi, measured: true, months: v.months }; applyYield(); render(); });
      setTimeout(() => { if (live(my, token)) computeShade(my, token, lat, lon).catch(() => { if (live(my, token)) { shaded = 'none'; render(); } }); }, 60);
    }, 30);
  });
}

function layers(k) {
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], out = [];
  // toit simulé : cellules en couleur vive (les seules bien exposées si l'option est cochée), visibles même sans les toits colorés
  if (sel) out.push(new ScatterplotLayer({ id: 'roofs-sel', data: simCells(sel, !!$('ro-sim-good')?.checked), getPosition: (c) => [c.x, c.y, c.z + 0.3], getFillColor: [255, 40, 200, 255], radiusUnits: 'meters', getRadius: 0.62, modelMatrix: m, parameters: { depthCompare: 'less-equal' } }));
  if (!cellData.length || !$('ro-show').checked) return out;
  const mode = $('ro-color').value;
  return [new ScatterplotLayer({ id: 'roofs', data: cellData, getPosition: (c) => [c.x, c.y, c.z + 0.15], getFillColor: (c) => (mode === 'solar' ? goodColor(c.f) : c.asp == null ? [150, 160, 175, 230] : aspColor(c.asp)), radiusUnits: 'meters', getRadius: 0.55, modelMatrix: m, updateTriggers: { getFillColor: mode }, parameters: { depthCompare: 'less-equal' } }), ...out];
}

export function resetRoofs() { run++; list = []; cellData = []; irr = null; shaded = 'wait'; fromTopo = false; sel = null; selTick++; if ($('ro-sim')) $('ro-sim').hidden = true; if ($('ro-info')) { $('ro-info').textContent = ''; $('ro-table').innerHTML = ''; } }
export function initRoofs() {
  hooks.layerProviders.push(layers);
  $('ro-go').onclick = go;
  $('ro-show').onchange = () => hooks.render();
  $('ro-color').onchange = () => hooks.render();
  $('ro-sort').onchange = () => { sort = $('ro-sort').value; render(); };
  initSim();
}
export { SORTS };
