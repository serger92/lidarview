// Analyses d'ensemble de la scène : bâtiments colorés par hauteur (avec filtre) et simulation de montée des eaux.
import { PointCloudLayer, TextLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { groundZ } from './ground.js';
import { ramp, gradientCss } from './colors.js';
import { listBuildings } from './building.js';
import { floodMask, waterSeeds } from './zones.js';
import { pointSizePx } from './render.js';

const BLD_RAMP = [[0, [90, 150, 230]], [6, [60, 200, 190]], [12, [150, 215, 80]], [20, [245, 215, 60]], [35, [240, 130, 50]], [60, [215, 40, 70]]];
const noDepth = { depthCompare: 'always', depthWriteEnabled: false };
const zMatrix = (k) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];

let blds = null, bldFor = null, bldData = null, bldLabels = [];
let flood = null, floodFor = null, floodLevel = 0, floodData = null, bldCells = null, seeds = null, pending = 0;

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

function setupFlood() {
  const s = state.store, g = state.ground;
  if (!s || !g) { $('flood-info').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; return false; }
  const [lo, hi] = groundRange(g), oz = s.origin[2], sl = $('flood-level');
  sl.min = Math.floor(lo + oz); sl.max = Math.ceil(hi + oz); sl.step = hi - lo > 60 ? 1 : 0.5;
  if (!floodFor || +sl.value < +sl.min || +sl.value > +sl.max || floodFor !== g) sl.value = Math.ceil(lo + oz) + 2;
  floodFor = g; seeds = waterSeeds(s, g); bldCells = null;
  return true;
}

function computeFlood() {
  const s = state.store, g = state.ground;
  if (!s || !g || floodFor !== g) return;
  const oz = s.origin[2], level = +$('flood-level').value - oz;
  const { mask, count } = floodMask(g, level, seeds);
  if (!bldCells) { bldCells = new Set(); for (let i = 0; i < s.n; i++) if (s.cls[i] === 6) { const cx = Math.floor(s.pos[3 * i] / g.cell) + g.N, cy = Math.floor(s.pos[3 * i + 1] / g.cell) + g.N; if (cx >= 0 && cy >= 0 && cx < g.W && cy < g.W) bldCells.add(cy * g.W + cx); } }
  let touched = 0;
  for (const k of bldCells) if (mask[k]) touched++;
  const pos = new Float32Array(count * 3);
  let o = 0;
  for (let k = 0; k < mask.length; k++) if (mask[k]) { pos.set([((k % g.W) - g.N + 0.5) * g.cell, (Math.floor(k / g.W) - g.N + 0.5) * g.cell, level + 0.05], 3 * o); o++; }
  floodData = { length: count, attributes: { getPosition: { value: pos, size: 3 } } };
  floodLevel = level;
  const a = g.cell * g.cell, low = groundRange(g)[0] + oz;
  $('flood-label').textContent = `${(+$('flood-level').value).toFixed(1)} m (+${(+$('flood-level').value - low).toFixed(1)} m)`;
  $('flood-info').textContent = `${(count * a / 10000).toFixed(2)} ha inondés` + (seeds.length ? ' à partir des plans d\'eau' : ' à partir du point le plus bas') +
    ` · ${touched} cellule${touched > 1 ? 's' : ''} de 16 m² avec du bâti touchées`;
  hooks.refresh();
}

let floodTimer = 0;
function toggleFloodPlay() {
  const sl = $('flood-level'), b = $('flood-play');
  if (floodTimer) { clearInterval(floodTimer); floodTimer = 0; b.textContent = '▶ Animer la montée'; return; }
  if (!$('flood-on').checked) { $('flood-on').checked = true; $('flood-on').dispatchEvent(new Event('change')); }
  b.textContent = '■ Arrêter';
  if (+sl.value >= +sl.max - 0.01) sl.value = sl.min;
  const lo = +sl.value, hi = +sl.max, step = Math.max(+sl.step, (hi - lo) / 60);
  floodTimer = setInterval(() => {
    const v = +sl.value + step;
    if (v >= hi) { sl.value = hi; computeFlood(); toggleFloodPlay(); return; }
    sl.value = v; computeFlood();
  }, 250);
}

function floodLayers(k) {
  if (!$('flood-on').checked || !floodData || floodFor !== state.ground) return [];
  const g = state.ground;
  return [new PointCloudLayer({ id: 'flood', data: floodData, getColor: [40, 130, 255, 150], pointSize: g.cell * 0.98, sizeUnits: 'common', material: false, modelMatrix: zMatrix(k), parameters: { depthWriteEnabled: false } })];
}

export function resetAnalyses() {
  if (floodTimer) toggleFloodPlay();
  blds = bldFor = bldData = flood = floodFor = floodData = bldCells = seeds = null; bldLabels = [];
  for (const id of ['bld-on', 'flood-on']) if ($(id)) $(id).checked = false;
  for (const id of ['bld-box', 'flood-box']) if ($(id)) $(id).hidden = true;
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
  $('flood-on').onchange = () => {
    $('flood-box').hidden = !$('flood-on').checked;
    if ($('flood-on').checked) { if (setupFlood()) setTimeout(computeFlood, 30); } else hooks.refresh();
  };
  let raf = 0;
  $('flood-play').onclick = toggleFloodPlay;
  $('flood-level').oninput = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(computeFlood); };
  // le sol est recalculé à la fin de chaque chargement
  const settle = hooks.onSettle;
  hooks.onSettle = (first) => { settle(first); refreshActive(); };
}
