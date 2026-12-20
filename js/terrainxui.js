// Détections du terrain : archéologie (ombrage multidirectionnel, ouverture du ciel, anomalies), lignes électriques, parois raides, humidité topographique.
import { PointCloudLayer, PathLayer, ScatterplotLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { ramp, gradientCss } from './colors.js';
import { fineGround, boxMean } from './relief.js';
import { fmtM, fmtArea } from './units.js';
import { focusView } from './render.js';
import { cardinal } from './walk.js';
import { hillshade, skyViewFactor, reliefAnomalies, ANOMALY_KINDS, detectPowerLines, findCliffs, slopeGrid, twiGrid, percentile } from './terrainx.js';
import { flowField } from './hydro.js';

const zMatrix = (k) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
const fine = { key: '', g: null };
const gridOf = (cell, passes = 10) => { // passes = 0 : uniquement des cellules mesurées (pas d'interpolation, qui crée de fausses marches au bord des trous)
  const s = state.store, key = `${s.n}:${cell}:${passes}`;
  if (fine.key !== key) { fine.g = fineGround(s, cell, passes); fine.key = key; }
  return fine.g;
};
const cellFor = (s) => (s.radius > 600 ? 2 : 1);
const msg = (id, t) => { $(id).textContent = t; };
const NOSOIL = 'Le nuage n\'est pas encore chargé.';
const TWI_RAMP = [[0, [200, 170, 110]], [0.5, [235, 235, 200]], [0.75, [110, 190, 220]], [1, [20, 60, 190]]];
const CLIFF_RAMP = [[0, [250, 220, 70]], [0.5, [240, 110, 40]], [1, [150, 30, 160]]];
const ANOM = { pos: [235, 140, 40], neg: [40, 120, 235] };

// Couche de cellules colorées : colorOf(k) renvoie [r, g, b] ou null
export function cellLayer(id, g, cells, colorOf) {
  const max = cells.length; let pos = new Float32Array(max * 3), col = new Uint8Array(max * 4), n = 0; // écrit directement dans les tampons : pas d'objet par cellule
  for (const k of cells) {
    const c = colorOf(k); if (!c) continue;
    pos[3 * n] = ((k % g.W) - g.N + 0.5) * g.cell; pos[3 * n + 1] = (Math.floor(k / g.W) - g.N + 0.5) * g.cell; pos[3 * n + 2] = g.z[k] + 0.1;
    col[4 * n] = c[0]; col[4 * n + 1] = c[1]; col[4 * n + 2] = c[2]; col[4 * n + 3] = 255; n++;
  }
  if (n < max) { pos = pos.slice(0, n * 3); col = col.slice(0, n * 4); }
  return { id, cell: g.cell, data: { length: n, attributes: { getPosition: { value: pos, size: 3 }, getColor: { value: col, size: 4, normalized: true } } } };
}
export const allCells = (g) => { const z = g.z; let n = 0; for (let k = 0; k < z.length; k++) if (!Number.isNaN(z[k])) n++; const a = new Int32Array(n); for (let k = 0, o = 0; k < z.length; k++) if (!Number.isNaN(z[k])) a[o++] = k; return a; };
const gray = (v) => { const t = Math.round(255 * Math.max(0, Math.min(1, v))); return [t, t, t]; };

let layerSet = {}, ar = null, lines = null, cliffs = null, twi = null;
const refresh = () => hooks.refresh();

// ---------- Archéologie ----------
function computeArcheo() {
  const s = state.store; if (!s) { msg('ar-info', NOSOIL); return; }
  msg('ar-info', 'Calcul…');
  setTimeout(() => {
    const raw = gridOf(cellFor(s)), g = { ...raw, z: boxMean(raw, raw.cell * 1.5, 3) }, mode = $('ar-mode').value, cells = allCells(g); // léger lissage : le bruit du relevé sous les arbres masque sinon les micro-reliefs
    if (mode === 'multi') { // trois ombrages d'azimuts différents dans les canaux rouge, vert, bleu : chaque talus se teinte selon son orientation
      const A = [315, 75, 195].map((az) => hillshade(g, az, 35, 3));
      layerSet.archeo = cellLayer('archeo', g, cells, (k) => (Number.isNaN(A[0][k]) ? null : [A[0][k], A[1][k], A[2][k]].map((v) => Math.max(0, Math.min(255, 255 * (0.5 + 1.3 * (v - 0.58)))))));
      ar = { text: 'Ombrage multidirectionnel : couleur = orientation de la pente, relief exagéré ×3.' };
    } else if (mode === 'svf') {
      const V = skyViewFactor(g, 10 / 1);
      layerSet.archeo = cellLayer('archeo', g, cells, (k) => (Number.isNaN(V[k]) ? null : gray((V[k] - 0.9) / 0.1)));
      ar = { text: 'Ouverture du ciel (10 m) : les fossés, fosses et chemins creux apparaissent en sombre.' };
    } else {
      const found = reliefAnomalies(g, { t: +$('ar-thr').value });
      const kindOf = new Map(); for (const a of found) for (const k of a.cells) kindOf.set(k, a.kind.startsWith('pos') ? ANOM.pos : ANOM.neg);
      layerSet.archeo = cellLayer('archeo', g, cells, (k) => kindOf.get(k) || [60, 64, 72]);
      ar = { found, text: `${found.length} anomalies (orange : relief en bosse, bleu : creux).` };
    }
    msg('ar-info', ar.text);
    renderAnomalies(); refresh();
  }, 30);
}
function renderAnomalies() {
  const top = ar?.found?.slice(0, 12) || [], oz = state.store?.origin[2] || 0;
  $('ar-table').innerHTML = top.length ? '<tr><th>Type</th><th>Longueur</th><th>Relief</th><th>Orient.</th></tr>' + top.map((a, i) => `<tr data-i="${i}"><td>${ANOMALY_KINDS[a.kind]}</td><td>${fmtM(a.length, 0)}</td><td>${a.kind.startsWith('neg') ? '−' : '+'}${fmtM(a.relief, 2)}</td><td>${a.kind.endsWith('lin') ? cardinal(a.azimuth) + '–' + cardinal((a.azimuth + 180) % 360) : '—'}</td></tr>`).join('') : '';
  for (const tr of $('ar-table').querySelectorAll('tr[data-i]')) tr.onclick = () => { const a = top[+tr.dataset.i]; focusView({ x: a.x, y: a.y, z: fine.g ? fine.g.z[a.cells[0]] : oz }); };
}

// ---------- Lignes électriques ----------
function computeLines() {
  const s = state.store, g = state.ground; if (!s || !g) { msg('pl-info', 'Le sol n\'est pas encore estimé : attends la fin du chargement.'); return; }
  msg('pl-info', 'Calcul…');
  setTimeout(() => {
    lines = detectPowerLines(s, g);
    const km = lines.lines.reduce((p, l) => p + l.length, 0) / 1000;
    msg('pl-info', lines.lines.length ? `${lines.lines.length} portée${lines.lines.length > 1 ? 's' : ''} · ${km.toFixed(2)} km de câbles · ${lines.pylons.length} pylône${lines.pylons.length > 1 ? 's' : ''} · hauteur moyenne ${fmtM(lines.lines.reduce((p, l) => p + l.height, 0) / lines.lines.length, 0)}` : 'Aucune ligne détectée dans cette scène.');
    refresh();
  }, 30);
}

// ---------- Parois raides ----------
function computeCliffs() {
  const s = state.store; if (!s) { msg('cf-info', NOSOIL); return; }
  msg('cf-info', 'Calcul…');
  setTimeout(() => {
    const g = gridOf(2, 0), found = findCliffs(g, { minSlope: +$('cf-slope').value, minHeight: +$('cf-minh').value });
    const sl = slopeGrid(g), rgb = [0, 0, 0]; cliffs = { found, g };
    layerSet.cliffs = cellLayer('cliffs', g, found.flatMap((c) => [...c.cells]), (k) => { ramp(CLIFF_RAMP, (sl[k] - 45) / 40, rgb, 0); return [rgb[0], rgb[1], rgb[2]]; });
    renderCliffs(); refresh();
  }, 30);
}
function renderCliffs() {
  const f = cliffs.found, top = f.slice(0, 12);
  msg('cf-info', f.length ? `${f.length} paroi${f.length > 1 ? 's' : ''} · la plus haute ${fmtM(f[0].height, 0)} · surface totale ${fmtArea(f.reduce((p, c) => p + c.area, 0))}` : 'Aucune paroi de cette hauteur dans la scène.');
  $('cf-table').innerHTML = top.length ? '<tr><th>Haut.</th><th>Pente</th><th>Face</th><th>Largeur</th></tr>' + top.map((c, i) => `<tr data-i="${i}"><td>${fmtM(c.height, 0)}</td><td>${Math.round(c.slope)}°</td><td>${cardinal(c.aspect)}</td><td>${fmtM(c.length, 0)}</td></tr>`).join('') : '';
  for (const tr of $('cf-table').querySelectorAll('tr[data-i]')) tr.onclick = () => { const c = top[+tr.dataset.i]; focusView({ x: c.x, y: c.y, z: c.z }); };
}

// ---------- Humidité topographique ----------
function computeTwi() {
  const s = state.store; if (!s) { msg('tw-info', NOSOIL); return; }
  msg('tw-info', 'Calcul…');
  setTimeout(() => {
    const g = gridOf(Math.max(2, cellFor(s))), T = twiGrid(g, flowField(g)), lo = percentile(T, 0.05), hi = percentile(T, 0.97), wet = percentile(T, 0.9);
    layerSet.twi = cellLayer('twi', g, allCells(g), (k) => { if (Number.isNaN(T[k])) return null; const rgb = [0, 0, 0]; ramp(TWI_RAMP, (T[k] - lo) / (hi - lo || 1), rgb, 0); return rgb; });
    let n = 0, tot = 0; for (let k = 0; k < T.length; k++) if (!Number.isNaN(T[k])) { tot++; if (T[k] >= wet) n++; }
    $('tw-legend').style.background = gradientCss(TWI_RAMP.map(([v, c]) => [v, c]));
    twi = { wet };
    msg('tw-info', `Indice d'humidité de ${lo.toFixed(1)} (sec) à ${hi.toFixed(1)} (très humide) · les 10 % les plus humides couvrent ${fmtArea(n * g.cell * g.cell)}, surtout dans les creux et les fonds de vallon`);
    refresh();
  }, 40);
}

// ---------- Calques ----------
function layers(k) {
  const m = zMatrix(k), out = [];
  const pc = (L) => new PointCloudLayer({ id: L.id, data: L.data, pointSize: L.cell * 1.05, sizeUnits: 'common', material: false, modelMatrix: m });
  if ($('ar-on').checked && layerSet.archeo) out.push(pc(layerSet.archeo));
  if ($('cf-on').checked && layerSet.cliffs) out.push(pc(layerSet.cliffs));
  if ($('tw-on').checked && layerSet.twi) out.push(pc(layerSet.twi));
  if ($('pl-on').checked && lines?.lines.length) {
    out.push(new PathLayer({ id: 'powerlines', data: lines.lines, getPath: (l) => [[l.a[0], l.a[1], l.za], [l.b[0], l.b[1], l.zb]], getColor: [255, 90, 40, 255], getWidth: 3, widthUnits: 'pixels', modelMatrix: m, parameters: { depthCompare: 'always' } }));
    if (lines.pylons.length) out.push(new ScatterplotLayer({ id: 'pylons', data: lines.pylons, getPosition: (p) => [p.x, p.y, p.z + p.h / 2], getFillColor: [255, 220, 40, 255], radiusUnits: 'pixels', getRadius: 5, modelMatrix: m, parameters: { depthCompare: 'always' } }));
  }
  return out;
}

export function resetTerrainX() {
  layerSet = {}; ar = lines = cliffs = twi = null; fine.key = ''; fine.g = null;
  for (const id of ['ar', 'pl', 'cf', 'tw']) { const c = $(id + '-on'); if (c) { c.checked = false; $(id + '-box').hidden = true; $(id + '-info').textContent = ''; } }
  for (const id of ['ar-table', 'cf-table']) if ($(id)) $(id).innerHTML = '';
}

export function initTerrainX() {
  hooks.layerProviders.push(layers);
  const wire = (id, compute, ctl) => {
    $(id + '-on').onchange = () => { $(id + '-box').hidden = !$(id + '-on').checked; if ($(id + '-on').checked) compute(); else refresh(); };
    for (const c of ctl) $(c).onchange = () => $(id + '-on').checked && compute();
  };
  wire('ar', computeArcheo, ['ar-mode', 'ar-thr']);
  wire('pl', computeLines, []);
  wire('cf', computeCliffs, ['cf-slope', 'cf-minh']);
  wire('tw', computeTwi, []);
}
