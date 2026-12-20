// Cartes du terrain superposées au nuage : relief local (LRM), réseau de ruissellement, cuvettes ; et panneau de statistiques de la scène.
import { PointCloudLayer } from 'deck.gl';
import { $, classInfo } from './util.js';
import { state, hooks } from './state.js';
import { ramp, gradientCss } from './colors.js';
import { fineGround, localRelief } from './relief.js';
import { flowOf, streamCells, pits } from './hydro.js';
import { sceneStats } from './stats.js';

const zMatrix = (k) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
const NET_RAMP = [[0, [140, 225, 255]], [1, [20, 80, 230]]];
const PIT_RAMP = [[0, [250, 225, 80]], [1, [70, 150, 235]], [3, [20, 40, 160]]];
const lrmRamp = (a) => [[-a, [40, 90, 220]], [-a / 3, [130, 190, 240]], [0, [235, 235, 235]], [a / 3, [245, 190, 120]], [a, [210, 40, 40]]];

let lrm = null, lrmKey = '', net = null, pit = null, statsOpen = false;
const data = (pos, col, n) => ({ length: n, attributes: { getPosition: { value: pos, size: 3 }, getColor: { value: col, size: 4, normalized: true } } });
const fmtInt = (v) => Math.round(v).toLocaleString('fr-FR');
const fmtVol = (v) => (v >= 1e6 ? (v / 1e6).toFixed(2) + ' hm³' : fmtInt(v) + ' m³');
const fmtArea = (v) => (v >= 1e4 ? (v / 1e4).toFixed(1) + ' ha' : fmtInt(v) + ' m²');

// ---------- Relief local ----------
const fineCache = { key: '', g: null };
function computeRelief() {
  const s = state.store;
  if (!s || !s.n) return;
  const cell = s.radius > 600 ? 2 : 1, key = `${s.n}:${cell}`;
  $('lrm-info').textContent = 'Calcul…';
  setTimeout(() => {
    if (fineCache.key !== key) { fineCache.g = fineGround(s, cell); fineCache.key = key; }
    const g = fineCache.g, L = localRelief(g, +$('lrm-r').value, 2 * cell), a = +$('lrm-amp').value, stops = lrmRamp(a);
    let n = 0;
    for (let k = 0; k < L.length; k++) if (!Number.isNaN(L[k])) n++;
    const pos = new Float32Array(n * 3), col = new Uint8Array(n * 4), rgb = [0, 0, 0];
    let o = 0, hi = 0, lo = 0;
    for (let k = 0; k < L.length; k++) {
      const v = L[k];
      if (Number.isNaN(v)) continue;
      pos[3 * o] = ((k % g.W) - g.N + 0.5) * cell; pos[3 * o + 1] = (Math.floor(k / g.W) - g.N + 0.5) * cell; pos[3 * o + 2] = g.z[k] + 0.08;
      ramp(stops, v, rgb, 0); col.set([rgb[0], rgb[1], rgb[2], 255], 4 * o); o++;
      if (v > a) hi++; else if (v < -a) lo++;
    }
    lrm = { data: data(pos, col, n), cell, n };
    $('lrm-legend').style.background = gradientCss(stops.map(([v, c]) => [(v + a) / (2 * a), c]));
    $('lrm-scale').textContent = `−${a} m … +${a} m`;
    $('lrm-info').textContent = `${fmtInt(n)} cellules de ${cell} m · ${(100 * (hi + lo) / Math.max(1, n)).toFixed(1)} % au-delà de ±${a} m (creux ${(100 * lo / Math.max(1, n)).toFixed(1)} %, bosses ${(100 * hi / Math.max(1, n)).toFixed(1)} %)`;
    hooks.refresh();
  }, 30);
}

// ---------- Réseau de ruissellement ----------
function computeNet() {
  const g = state.ground;
  if (!g) { $('net-info').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; return; }
  $('net-info').textContent = 'Calcul…';
  setTimeout(() => {
    const f = flowOf(g), minCells = Math.max(2, Math.ceil((+$('net-min').value * 1e4) / (g.cell * g.cell))), cells = streamCells(f, minCells);
    const n = cells.length, pos = new Float32Array(n * 3), col = new Uint8Array(n * 4), rgb = [0, 0, 0], lmin = Math.log(minCells);
    let lmax = lmin + 1;
    for (const k of cells) lmax = Math.max(lmax, Math.log(f.acc[k]));
    cells.forEach((k, o) => {
      pos[3 * o] = ((k % g.W) - g.N + 0.5) * g.cell; pos[3 * o + 1] = (Math.floor(k / g.W) - g.N + 0.5) * g.cell; pos[3 * o + 2] = g.z[k] + 0.5;
      ramp(NET_RAMP, (Math.log(f.acc[k]) - lmin) / (lmax - lmin), rgb, 0); col.set([rgb[0], rgb[1], rgb[2], 240], 4 * o);
    });
    net = { data: data(pos, col, n), n, cell: g.cell, for: g };
    const big = cells.reduce((m, k) => Math.max(m, f.acc[k]), 0);
    $('net-info').textContent = n ? `${fmtInt(n)} cellules de talweg (≈ ${((n * g.cell) / 1000).toFixed(1)} km) · le plus grand collecte ${fmtArea(big * g.cell * g.cell)}` : 'Aucun écoulement n\'atteint ce seuil : choisis une surface plus petite.';
    hooks.refresh();
  }, 30);
}

// ---------- Cuvettes ----------
function computePits() {
  const g = state.ground;
  if (!g) { $('pit-info').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; return; }
  $('pit-info').textContent = 'Calcul…';
  setTimeout(() => {
    const f = flowOf(g), r = pits(f, +$('pit-depth').value, 2), { depth } = r;
    let n = 0;
    for (let k = 0; k < depth.length; k++) if (depth[k]) n++;
    const pos = new Float32Array(n * 3), col = new Uint8Array(n * 4), rgb = [0, 0, 0];
    let o = 0;
    for (let k = 0; k < depth.length; k++) {
      if (!depth[k]) continue;
      pos[3 * o] = ((k % g.W) - g.N + 0.5) * g.cell; pos[3 * o + 1] = (Math.floor(k / g.W) - g.N + 0.5) * g.cell; pos[3 * o + 2] = g.z[k] + 0.5;
      ramp(PIT_RAMP, depth[k], rgb, 0); col.set([rgb[0], rgb[1], rgb[2], 235], 4 * o); o++;
    }
    pit = { data: data(pos, col, n), n, cell: g.cell, for: g };
    const total = r.pits.reduce((t, p) => t + p.volume, 0), deep = r.pits.reduce((m, p) => Math.max(m, p.maxDepth), 0);
    $('pit-info').textContent = r.pits.length
      ? `${r.pits.length} cuvette${r.pits.length > 1 ? 's' : ''} · ${fmtVol(total)} d'eau stockable · la plus profonde ${deep.toFixed(1)} m · la plus grande ${fmtVol(r.pits[0].volume)}`
      : 'Aucune cuvette de cette profondeur dans la scène.';
    hooks.refresh();
  }, 30);
}

function layers(k) {
  const m = zMatrix(k), out = [];
  if ($('lrm-on').checked && lrm) out.push(new PointCloudLayer({ id: 'lrm', data: lrm.data, pointSize: lrm.cell * 1.05, sizeUnits: 'common', material: false, modelMatrix: m }));
  if ($('net-on').checked && net && net.for === state.ground) out.push(new PointCloudLayer({ id: 'net', data: net.data, pointSize: net.cell * 0.98, sizeUnits: 'common', material: false, modelMatrix: m, parameters: { depthCompare: 'always', depthWriteEnabled: false } }));
  if ($('pit-on').checked && pit && pit.for === state.ground) out.push(new PointCloudLayer({ id: 'pits', data: pit.data, pointSize: pit.cell * 0.98, sizeUnits: 'common', material: false, modelMatrix: m, parameters: { depthCompare: 'always', depthWriteEnabled: false } }));
  return out;
}

// ---------- Statistiques ----------
export function showStats() {
  const s = state.store, out = $('stats-out');
  if (!s || !s.n) { out.textContent = 'Aucun nuage chargé.'; return; }
  const st = sceneStats(s), rows = st.classes.slice(0, 12).map(({ c, n, frac }) => {
    const [name, rgb] = classInfo(c);
    return `<tr><td><i class="sw" style="background:rgb(${rgb})"></i>${name}</td><td>${fmtInt(n)}</td><td>${(100 * frac).toFixed(1)} %</td></tr>`;
  }).join('');
  out.innerHTML =
    `<table><tr><td>Points</td><td colspan="2"><b>${fmtInt(st.n)}</b>${state.shown ? ` (${fmtInt(state.shown.m)} affichés)` : ''}</td></tr>` +
    `<tr><td>Emprise</td><td colspan="2"><b>${fmtArea(st.area)}</b></td></tr>` +
    `<tr><td>Densité</td><td colspan="2"><b>${st.density.toFixed(1)}</b> points/m²</td></tr>` +
    `<tr><td>Altitudes</td><td colspan="2"><b>${st.zMin.toFixed(0)}</b> à <b>${st.zMax.toFixed(0)}</b> m (sol moyen ${Number.isNaN(st.groundMean) ? '—' : st.groundMean.toFixed(0)} m)</td></tr></table>` +
    `<table class="cls"><tr><th style="text-align:left">Classe</th><th>Points</th><th>Part</th></tr>${rows}</table>`;
}

export function resetTerrainViz() {
  lrm = net = pit = null; lrmKey = '';
  for (const id of ['lrm-on', 'net-on', 'pit-on']) if ($(id)) { $(id).checked = false; $(id.replace('-on', '-box')).hidden = true; }
  if (statsOpen) showStats();
}

export function initTerrainViz() {
  hooks.layerProviders.push(layers);
  $('lrm-legend').style.background = gradientCss(lrmRamp(1).map(([v, c]) => [(v + 1) / 2, c]));
  const wire = (id, compute, ctl) => {
    $(id + '-on').onchange = () => { $(id + '-box').hidden = !$(id + '-on').checked; if ($(id + '-on').checked) compute(); else hooks.refresh(); };
    for (const c of ctl) $(c).onchange = () => $(id + '-on').checked && compute();
  };
  wire('lrm', computeRelief, ['lrm-r', 'lrm-amp']);
  wire('net', computeNet, ['net-min']);
  wire('pit', computePits, ['pit-depth']);
  $('lrm-bare').onclick = () => $('bare-terrain').click();
  $('stats-card').addEventListener('toggle', () => { statsOpen = $('stats-card').open; if (statsOpen) showStats(); });
  // le nuage et le sol sont recalculés à la fin de chaque chargement
  let timer = 0;
  const settle = hooks.onSettle;
  hooks.onSettle = (first) => {
    settle(first);
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (statsOpen) showStats();
      const key = state.store ? `${state.store.n}` : '';
      if ($('lrm-on').checked && key !== lrmKey) { lrmKey = key; computeRelief(); }
      if ($('net-on').checked && net?.for !== state.ground) computeNet();
      if ($('pit-on').checked && pit?.for !== state.ground) computePits();
    }, 400);
  };
}
