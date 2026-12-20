// Analyses d'ensemble de la scène : bâtiments colorés par hauteur (avec filtre) et simulation de montée des eaux.
import { PointCloudLayer, TextLayer, PathLayer } from 'deck.gl';
import { $, esc } from './util.js';
import { state, hooks } from './state.js';
import { groundZ } from './ground.js';
import { ramp, gradientCss } from './colors.js';
import { listBuildings, selectInRing } from './building.js';
import { waterSeeds } from './zones.js';
import { stepLevel, edgeSeeds, validCells, clipGround, floodAt, waterStats, ringCells, pointCells, touchedBuildings, seriesLevels, seriesPoint, seriesSvg } from './floodcore.js';
import { ringArea, ringBox } from './geom.js';
import { ensureBuildings } from './vectors.js';
import { fmtM, fmtArea } from './units.js';
import { pointSizePx, focusView } from './render.js';

const BLD_RAMP = [[0, [90, 150, 230]], [6, [60, 200, 190]], [12, [150, 215, 80]], [20, [245, 215, 60]], [35, [240, 130, 50]], [60, [215, 40, 70]]];
const noDepth = { depthCompare: 'always', depthWriteEnabled: false };
const zMatrix = (k) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];

let blds = null, bldFor = null, bldData = null, bldLabels = [];
let floodFor = null, floodData = null, seeds = null, edge = null, pending = 0, fLow = 0; // seeds : plans d'eau ; edge : bord de la scène (mode mer) ; fLow : point bas (relatif)
let fGrid = null; // sol limité à l'emprise des dalles (le comblement des trous de buildGround déborde autour) : c'est lui qu'on inonde
let fBlds = null, fTopo = false, fHits = [], hitData = null, hitRings = []; // emprises des bâtiments sur la grille du sol, puis ceux que l'eau atteint
let curve = [], curveSpan = [0, 1], curveRun = 0, curveTimer = 0;
const CURVE_N = 20, HIT_MAX = 300000, SPEEDS = { slow: 900, normal: 450, fast: 160 };
const DEPTH_RAMP = [[0, [170, 222, 255]], [1, [75, 155, 240]], [2.5, [32, 85, 195]], [4, [12, 36, 112]]];

// ---------- Bâtiments par hauteur ----------
function computeBuildings() {
  const s = state.store, g = state.ground;
  if (!s || !g) { $('bld-info').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; return; }
  if (bldFor !== g) { blds = listBuildings(s, (x, y) => groundZ(g, x, y)); bldFor = g; }
  const lo = +$('bld-min').value || 0, hi = +$('bld-max').value || 1e9;
  const sel = blds.filter((b) => b.height >= lo && b.height <= hi);
  let n = 0;
  for (const b of sel) n += b.idx.length;
  const pos = new Float32Array(n * 3), col = new Uint8Array(n * 4), rgb = [0, 0, 0];
  let o = 0;
  for (const b of sel) {
    ramp(BLD_RAMP, b.height, rgb, 0);
    for (const i of b.idx) { pos.set(s.pos.subarray(3 * i, 3 * i + 3), 3 * o); col.set([rgb[0], rgb[1], rgb[2], 255], 4 * o); o++; }
  }
  bldData = { length: n, attributes: { getPosition: { value: pos, size: 3 }, getColor: { value: col, size: 4, normalized: true } } };
  bldLabels = [...sel].sort((a, b) => b.area - a.area).slice(0, 40).map((b) => ({ p: [b.cx, b.cy, b.roof + 1.5], text: `${b.height.toFixed(0)} m` }));
  const mean = sel.length ? sel.reduce((t, b) => t + b.height, 0) / sel.length : 0, tall = sel.reduce((m, b) => (b.height > m.height ? b : m), { height: 0 });
  $('bld-info').textContent = sel.length
    ? `${sel.length} bâtiment${sel.length > 1 ? 's' : ''} sur ${blds.length} · hauteur moyenne ${mean.toFixed(1)} m · le plus haut ${tall.height.toFixed(1)} m (toit à ${(tall.roof + s.origin[2]).toFixed(0)} m)`
    : `Aucun bâtiment entre ${lo} et ${hi} m (${blds.length} détectés).`;
  hooks.refresh();
}

function buildingLayers(k) {
  if (!$('bld-on').checked || !bldData || bldFor !== state.ground) return [];
  return [
    new PointCloudLayer({ id: 'bld-height', data: bldData, pointSize: pointSizePx() + 1, sizeUnits: 'pixels', material: false, modelMatrix: zMatrix(k), parameters: { depthCompare: 'less-equal' } }),
    ...(bldLabels.length ? [new TextLayer({
      id: 'bld-text', data: bldLabels, getPosition: (d) => d.p, getText: (d) => d.text, getSize: 13, sizeUnits: 'pixels', getColor: [255, 255, 255], background: true,
      getBackgroundColor: [20, 22, 28, 210], backgroundPadding: [5, 2], fontFamily: 'system-ui, sans-serif', fontWeight: 600, characterSet: 'auto', modelMatrix: zMatrix(k), parameters: noDepth,
    })] : []),
  ];
}

// ---------- Montée des eaux ----------
function groundRange(g) {
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < g.z.length; k++) { const v = g.z[k]; if (v < lo) lo = v; if (v > hi) hi = v; }
  return [lo, hi];
}

const fmtInt = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, '\u202f');
const fmtVol = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)} millions de m³` : `${fmtInt(v)} m³`);
const plural = (n) => (n > 1 ? 's' : '');
const seedsFor = (mode, g) => (mode === 'sea' ? (edge ??= edgeSeeds(g)) : seeds);

// Sol restreint aux dalles ; sans emprise connue (ou si aucune cellule n'y tombe), la grille entière
function floodGround(s, g) {
  const [ox, oy] = s.origin, boxes = (state.tileBoxes?.length ? state.tileBoxes : state.tileBox ? [state.tileBox] : []).map((b) => [b[0] - ox, b[1] - oy, b[2] - ox, b[3] - oy]);
  if (!boxes.length || boxes.some((b) => !b.every(Number.isFinite))) return g;
  const valid = validCells(g, boxes);
  return valid.includes(1) ? clipGround(g, valid) : g;
}

function setupFlood() {
  const s = state.store, g = state.ground;
  if (!s || !g) { $('flood-info').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; return false; }
  const fresh = floodFor !== g;
  if (fresh || !fGrid) fGrid = floodGround(s, g);
  const [lo, hi] = groundRange(fGrid), oz = s.origin[2], sl = $('flood-level');
  sl.min = Math.floor(lo + oz); sl.max = Math.ceil(hi + oz); sl.step = 0.05; // grille fine : le pas (0,1 à 1 m) est appliqué par les boutons et l'animation
  if (!floodFor || +sl.value < +sl.min || +sl.value > +sl.max) sl.value = Math.min(+sl.max, Math.ceil(lo + oz) + 2);
  $('flood-num').min = sl.min; $('flood-num').max = sl.max; $('flood-num').step = $('flood-step').value;
  floodFor = g; fLow = lo;
  if (fresh) { seeds = waterSeeds(s, g).filter((k) => !Number.isNaN(fGrid.z[k])); edge = null; fBlds = null; fHits = []; prepareFloodBuildings(); }
  if (fresh || curve.length <= CURVE_N) startCurve();
  return true;
}

// Emprises des bâtiments sur la grille du sol : BD TOPO si elle répond, sinon les bâtiments détectés dans le nuage
function prepareFloodBuildings() {
  const s = state.store, g = state.ground, token = state.loadToken, [ox, oy] = s.origin;
  const live = () => token === state.loadToken && floodFor === g && state.ground === g;
  ensureBuildings().then((raw) => setTimeout(() => {
    if (!live()) return;
    if (raw?.length) {
      fBlds = raw.map((b) => {
        const ring = b.ring.map(([x, y]) => [x - ox, y - oy]), bb = ringBox(ring);
        return { ring, cells: ringCells(g, ring), cx: (bb[0] + bb[2]) / 2, cy: (bb[1] + bb[3]) / 2, area: ringArea(ring), usage: b.usage };
      }).filter((b) => b.cells.length);
      fTopo = true;
    } else {
      if (bldFor !== g) { blds = listBuildings(s, (x, y) => groundZ(g, x, y)); bldFor = g; }
      fBlds = blds.map((b) => ({ idx: b.idx, cells: pointCells(g, s.pos, b.idx), cx: b.cx, cy: b.cy, area: b.area }));
      fTopo = false;
    }
    if ($('flood-on').checked) { startCurve(); computeFlood(); } else curve = []; // case décochée : la courbe calculée sans bâtiments est jetée, elle sera refaite au recochage
  }, 30));
}

// Courbe niveau → surface et bâtiments touchés : un niveau par tranche de temps, abandonnée si la scène, la source ou les bâtiments changent
function cancelCurve() { clearTimeout(curveTimer); curveTimer = 0; curveRun++; }
function startCurve() {
  cancelCurve(); curve = []; drawCurve();
  const s = state.store, g = state.ground;
  if (!s || !g || floodFor !== g) return;
  const token = state.loadToken, my = curveRun, mode = $('flood-src').value, bl = fBlds, fg = fGrid || g;
  const levels = seriesLevels(fLow, +$('flood-level').max - s.origin[2], CURVE_N);
  curveSpan = [levels[0], levels[levels.length - 1]];
  let i = 0;
  const next = () => {
    curveTimer = 0;
    if (my !== curveRun || token !== state.loadToken || floodFor !== state.ground || !$('flood-on').checked) return;
    curve.push(seriesPoint(fg, levels[i++], mode, seedsFor(mode, fg), bl)); drawCurve();
    if (i < levels.length) curveTimer = setTimeout(next, 20);
  };
  curveTimer = setTimeout(next, 250);
}

function drawCurve() {
  const s = state.store, box = $('flood-chart');
  if (!box) return;
  if (!s || curve.length < 2) { box.innerHTML = ''; return; }
  const oz = s.origin[2];
  box.innerHTML = seriesSvg(curve, +$('flood-level').value - oz, {
    lo: fmtM(curveSpan[0] + oz, 0), hi: fmtM(curveSpan[1] + oz, 0), area: fmtArea(Math.max(...curve.map((p) => p.area))),
    touched: fBlds ? `${Math.max(...curve.map((p) => p.touched))} bât.` : '',
  }, curveSpan);
  box.title = curve.length <= CURVE_N ? 'Courbe en cours de calcul…' : 'Surface inondée (trait plein) et bâtiments touchés (tirets) selon le niveau de l\'eau ; le repère vertical est le niveau courant';
}

function computeFlood() {
  const s = state.store, g = state.ground;
  if (!s || !g || floodFor !== g) return;
  const oz = s.origin[2], abs = +$('flood-level').value, level = abs - oz, mode = $('flood-src').value, fg = fGrid || g; // fg : sol limité aux dalles
  const { mask, count } = floodAt(fg, level, mode, seedsFor(mode, fg)), st = waterStats(fg, mask, level);
  // eau : un carré par cellule, coloré selon la hauteur d'eau (clair = peu profond, foncé = profond)
  const pos = new Float32Array(count * 3), col = new Uint8Array(count * 4);
  let o = 0;
  for (let k = 0; k < mask.length; k++) if (mask[k]) {
    pos[3 * o] = ((k % g.W) - g.N + 0.5) * g.cell; pos[3 * o + 1] = (Math.floor(k / g.W) - g.N + 0.5) * g.cell; pos[3 * o + 2] = level + 0.05;
    ramp(DEPTH_RAMP, level - fg.z[k], col, 4 * o); col[4 * o + 3] = 170; o++;
  }
  floodData = { length: count, attributes: { getPosition: { value: pos, size: 3 }, getColor: { value: col, size: 4, normalized: true } } };
  // bâtiments touchés : points du nuage surlignés (plafonnés) et contour des emprises BD TOPO
  fHits = fBlds ? touchedBuildings(fg, mask, level, fBlds) : [];
  const hp = [];
  let np = 0;
  for (const h of fHits) {
    const b = fBlds[h.i]; b.idx ??= selectInRing(s, b.ring).indices;
    if (np + b.idx.length > HIT_MAX) continue;
    hp.push(b.idx); np += b.idx.length;
  }
  const hpos = new Float32Array(np * 3);
  o = 0;
  for (const idx of hp) for (const i of idx) { hpos[3 * o] = s.pos[3 * i]; hpos[3 * o + 1] = s.pos[3 * i + 1]; hpos[3 * o + 2] = s.pos[3 * i + 2]; o++; }
  hitData = np ? { length: np, attributes: { getPosition: { value: hpos, size: 3 } } } : null;
  hitRings = fHits.filter((h) => fBlds[h.i].ring).slice(0, 2000).map((h) => { const r = fBlds[h.i].ring; return [...r, r[0]].map((p) => [p[0], p[1], level + 0.3]); });

  const num = $('flood-num');
  if (document.activeElement !== num) num.value = abs.toFixed(2);
  $('flood-label').textContent = `${fmtM(abs, 2)} (+${fmtM(abs - fLow - oz, 2)})`; // même unité que la courbe et la légende
  $('flood-deep').textContent = `≥ ${fmtM(DEPTH_RAMP[DEPTH_RAMP.length - 1][0], 0)}`;
  const from = mode === 'sea' ? 'depuis le bord de la scène' : mode === 'all' ? 'cuvettes comprises' : seeds.some((k) => fg.z[k] <= level) ? 'à partir des plans d\'eau' : 'à partir du point le plus bas';
  const n = fHits.length;
  $('flood-info').textContent = `Surface inondée ${fmtArea(st.area)} ${from} · volume d'eau ≈ ${fmtVol(st.volume)} · profondeur maximale ${fmtM(st.maxDepth)}` +
    (fBlds ? ` · ${n} bâtiment${plural(n)} touché${plural(n)} sur ${fBlds.length} (${fTopo ? 'emprises BD TOPO' : 'détectés dans le nuage'})${n ? `, jusqu'à ${fmtM(fHits[0].depth, 2)} d'eau au pied` : ''}` : ' · bâtiments : calcul…');
  const top = fHits.slice(0, 10);
  $('flood-table').innerHTML = top.length ? '<tr><th>Bâtiment</th><th>Eau au pied</th><th>Emprise</th></tr>' + top.map((h, i) => {
    const b = fBlds[h.i];
    return `<tr data-i="${i}"><td>${i + 1}${b.usage ? ` · ${esc(b.usage)}` : ''}</td><td>${fmtM(h.depth, 2)}</td><td>${fmtArea(b.area)}</td></tr>`;
  }).join('') : '';
  for (const tr of $('flood-table').querySelectorAll('tr[data-i]')) tr.onclick = () => { const b = fBlds[top[+tr.dataset.i].i]; focusView({ x: b.cx, y: b.cy, z: groundZ(g, b.cx, b.cy) }); };
  drawCurve();
  hooks.refresh();
}

// Fixe le niveau (altitude en mètres), borné à la plage du curseur, puis recalcule
function setLevel(v) {
  const sl = $('flood-level');
  if (!Number.isFinite(v) || floodFor !== state.ground) return;
  sl.value = Math.min(+sl.max, Math.max(+sl.min, v));
  computeFlood();
}
const stepBy = (dir) => { const sl = $('flood-level'); setLevel(stepLevel(+sl.value, +$('flood-step').value, dir, +sl.min, +sl.max)); };

// Animation pas à pas : un seul minuteur (floodTimer), réarmé après chaque pas ; la vitesse et le pas sont relus à chaque fois
let floodTimer = 0, floodPaused = false, animToken = 0;
const animDelay = () => SPEEDS[$('flood-speed').value] || SPEEDS.normal;
function animUi() {
  const active = !!floodTimer || floodPaused;
  $('flood-play').textContent = active ? '■ Arrêter' : '▶ Animer la montée';
  if ($('flood-pause')) { $('flood-pause').hidden = !active; $('flood-pause').textContent = floodPaused ? '▶ Reprendre' : '⏸ Pause'; }
}
function stopAnim() { clearTimeout(floodTimer); floodTimer = 0; floodPaused = false; animUi(); }
function animTick() {
  floodTimer = 0;
  const sl = $('flood-level');
  if (animToken !== state.loadToken || !$('flood-on').checked) { stopAnim(); return; }
  if (floodFor !== state.ground) { floodTimer = setTimeout(animTick, 400); return; } // sol en cours de reconstruction (nœuds chargés) : on attend que refreshActive le rattache
  stepBy(1);
  if (+sl.value >= +sl.max - 1e-6) { stopAnim(); return; }
  floodTimer = setTimeout(animTick, animDelay());
}
function toggleFloodPlay() {
  const sl = $('flood-level');
  if (floodTimer || floodPaused) { stopAnim(); return; }
  if (!$('flood-on').checked) { $('flood-on').checked = true; $('flood-on').dispatchEvent(new Event('change')); }
  if (floodFor !== state.ground || !state.ground) return;
  if (+sl.value >= +sl.max - 0.01) setLevel(+sl.min);
  animToken = state.loadToken;
  floodTimer = setTimeout(animTick, animDelay()); animUi();
}
function toggleFloodPause() {
  if (floodTimer) { clearTimeout(floodTimer); floodTimer = 0; floodPaused = true; } else if (floodPaused) { floodPaused = false; floodTimer = setTimeout(animTick, animDelay()); }
  animUi();
}

function floodLayers(k) {
  if (!$('flood-on').checked || !floodData || floodFor !== state.ground) return [];
  const g = state.ground;
  return [
    new PointCloudLayer({ id: 'flood', data: floodData, pointSize: g.cell * 0.98, sizeUnits: 'common', material: false, modelMatrix: zMatrix(k), parameters: { depthWriteEnabled: false } }),
    ...(hitData ? [new PointCloudLayer({ id: 'flood-hit', data: hitData, getColor: [255, 96, 40, 255], pointSize: pointSizePx() + 1, sizeUnits: 'pixels', material: false, modelMatrix: zMatrix(k), parameters: { depthCompare: 'less-equal' } })] : []),
    ...(hitRings.length ? [new PathLayer({ id: 'flood-rings', data: hitRings, getPath: (d) => d, getColor: [255, 96, 40, 255], getWidth: 2, widthUnits: 'pixels', modelMatrix: zMatrix(k), parameters: noDepth })] : []),
  ];
}

export function resetAnalyses() {
  stopAnim(); cancelCurve();
  blds = bldFor = bldData = floodFor = floodData = seeds = edge = fBlds = hitData = fGrid = null; bldLabels = []; fHits = []; hitRings = []; curve = [];
  for (const id of ['bld-on', 'flood-on']) if ($(id)) $(id).checked = false;
  for (const id of ['bld-box', 'flood-box']) if ($(id)) $(id).hidden = true;
  for (const id of ['flood-info', 'flood-table', 'flood-chart']) if ($(id)) $(id).innerHTML = '';
}

// Le nuage a changé (fin d'un chargement) : relance les analyses actives sur le nouveau sol
function refreshActive() {
  clearTimeout(pending);
  pending = setTimeout(() => {
    if ($('bld-on').checked && bldFor !== state.ground) computeBuildings();
    if ($('flood-on').checked && floodFor !== state.ground && setupFlood()) computeFlood();
  }, 300);
}

export function initAnalyses() {
  $('bld-legend').style.background = gradientCss(BLD_RAMP);
  hooks.layerProviders.push((k) => [...buildingLayers(k), ...floodLayers(k)]);
  $('bld-on').onchange = () => {
    $('bld-box').hidden = !$('bld-on').checked;
    if ($('bld-on').checked) { $('bld-info').textContent = 'Calcul…'; setTimeout(computeBuildings, 30); } else hooks.refresh();
  };
  for (const id of ['bld-min', 'bld-max']) $(id).onchange = () => $('bld-on').checked && computeBuildings();
  $('flood-legend').style.background = gradientCss(DEPTH_RAMP);
  $('flood-on').onchange = () => {
    $('flood-box').hidden = !$('flood-on').checked;
    if ($('flood-on').checked) { if (setupFlood()) setTimeout(computeFlood, 30); } else { stopAnim(); cancelCurve(); hooks.refresh(); }
  };
  let raf = 0;
  $('flood-play').onclick = toggleFloodPlay;
  $('flood-pause').onclick = toggleFloodPause;
  $('flood-minus').onclick = () => stepBy(-1);
  $('flood-plus').onclick = () => stepBy(1);
  $('flood-num').onchange = () => { // le champ garde le focus après Entrée : on y remet le niveau réellement appliqué (borné, arrondi au pas du curseur)
    const n = $('flood-num'); setLevel(parseFloat(n.value.replace(',', '.')));
    if (floodFor === state.ground) n.value = (+$('flood-level').value).toFixed(2);
  };
  $('flood-step').onchange = () => { $('flood-num').step = $('flood-step').value; };
  $('flood-src').onchange = () => { if (floodFor !== state.ground) return; startCurve(); computeFlood(); };
  $('flood-level').oninput = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(computeFlood); };
  // le sol est recalculé à la fin de chaque chargement
  const settle = hooks.onSettle;
  hooks.onSettle = (first) => { settle(first); refreshActive(); };
}
