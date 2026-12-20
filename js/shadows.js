// Soleil et ombres : date et heure légale → position du soleil → ombres portées du relief, des bâtiments et de la végétation.
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { toWgs } from './geo.js';
import { sunPosition, parisToUtc } from './sun.js';
import { PointCloudLayer } from 'deck.gl';
import { buildDsm, shadeGrid, sunHours } from './shadow.js';

let timer = 0, playing = 0, seq = 0;
const fmtHour = (h) => `${String(Math.floor(h)).padStart(2, '0')} h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

function sun() {
  const s = state.store;
  const [lon, lat] = toWgs.forward([s.origin[0], s.origin[1]]);
  return sunPosition(parisToUtc($('sun-date').value, +$('sun-hour').value), lat, lon);
}

function readout() {
  $('sun-hour-label').textContent = fmtHour(+$('sun-hour').value);
  if (!state.store) return;
  const p = sun();
  $('sun-info').textContent = p.elevation > 0 ? `Soleil : azimut ${p.azimuth.toFixed(0)}° · hauteur ${p.elevation.toFixed(0)}°` : 'Soleil sous l\'horizon : tout est à l\'ombre';
}

// Recalcule le DSM (si le nuage a changé) et les ombres, puis redessine
export function updateShadows(rebuildDsm = false) {
  readout();
  if (!$('shadow-on').checked || !state.store || !state.ground) { if (state.shadow) { state.shadow = null; hooks.render(); } return; }
  if (rebuildDsm || !state.dsm) state.dsm = buildDsm(state.store, state.ground);
  const p = sun();
  state.shadow = { id: ++seq, dsm: state.dsm, shade: shadeGrid(state.dsm, p.azimuth, p.elevation) };
  hooks.render();
}

const schedule = () => { clearTimeout(timer); timer = setTimeout(() => updateShadows(), 120); };

function togglePlay() {
  if (playing) { clearInterval(playing); playing = 0; $('sun-play').textContent = '▶ Animer la journée'; return; }
  if (!$('shadow-on').checked) { $('shadow-on').checked = true; }
  $('sun-play').textContent = '■ Arrêter';
  let h = 6;
  playing = setInterval(() => {
    $('sun-hour').value = h; updateShadows();
    h += 0.5;
    if (h > 21.5) togglePlay();
  }, 450);
}

// ---------- Heures de soleil sur la journée ----------
let day = null; // { dsm, data, mean, max }
const sunRamp = (t) => { const c = [[40, 60, 140], [120, 90, 160], [230, 120, 80], [255, 220, 70]], x = Math.max(0, Math.min(1, t)) * 3, i = Math.min(2, Math.floor(x)), f = x - i; return c[i].map((v, j) => Math.round(v + (c[i + 1][j] - v) * f)); };
async function computeDay() {
  const s = state.store, g = state.ground; if (!s || !g) { $('sun-day-info').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; return; }
  const dsm = state.dsm || (state.dsm = buildDsm(s, g)), [lon, lat] = toWgs.forward([s.origin[0], s.origin[1]]), suns = [];
  for (let h = 4; h <= 22; h += 0.5) suns.push({ ...sunPosition(parisToUtc($('sun-date').value, h), lat, lon), hours: 0.5 });
  const up = suns.filter((q) => q.elevation > 0.5), total = new Float32Array(dsm.W * dsm.W);
  $('sun-day').disabled = true;
  for (let i = 0; i < up.length; i++) { // par petits lots : l'interface reste réactive
    $('sun-day-info').textContent = `Calcul… ${Math.round((i / up.length) * 100)} %`;
    const part = sunHours(dsm, [up[i]]); for (let k = 0; k < total.length; k++) total[k] += part[k];
    await new Promise((r) => setTimeout(r, 0));
  }
  $('sun-day').disabled = false;
  let n = 0, sum = 0, max = 0; const pos = [], col = [];
  for (let k = 0; k < total.length; k++) {
    const cx = k % dsm.W, cy = Math.floor(k / dsm.W);
    pos.push((cx - dsm.N + 0.5) * dsm.cell, (cy - dsm.N + 0.5) * dsm.cell, dsm.z[k] + 0.1); n++; sum += total[k]; if (total[k] > max) max = total[k];
  }
  const span = Math.max(1, max), colors = new Uint8Array(n * 4);
  for (let k = 0, o = 0; k < total.length; k++) { const c = sunRamp(total[k] / span); colors.set([c[0], c[1], c[2], 255], 4 * o++); }
  const dayLen = up.length * 0.5;
  day = { cell: dsm.cell, data: { length: n, attributes: { getPosition: { value: Float32Array.from(pos), size: 3 }, getColor: { value: colors, size: 4, normalized: true } } }, for: state.store };
  $('sun-day-show').hidden = false; $('sun-day-on').checked = true; $('sun-day-legend').hidden = false;
  $('sun-day-legend').style.background = 'linear-gradient(90deg, rgb(40,60,140), rgb(120,90,160), rgb(230,120,80), rgb(255,220,70))';
  $('sun-day-info').textContent = `Jour de ${dayLen.toFixed(1)} h de soleil au-dessus de l'horizon · ensoleillement moyen ${(sum / n).toFixed(1)} h · maximum ${max.toFixed(1)} h (de bleu : à l'ombre, à jaune : plein soleil)`;
  hooks.refresh();
}
function dayLayers(k) {
  if (!day || day.for !== state.store || !$('sun-day-on').checked) return [];
  return [new PointCloudLayer({ id: 'sun-day', data: day.data, pointSize: day.cell * 0.98, sizeUnits: 'common', material: false, modelMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], opacity: 0.85 })];
}

export function initShadows() {
  hooks.layerProviders.push(dayLayers);
  $('sun-day').onclick = computeDay; $('sun-day-on').onchange = () => hooks.refresh();
  const d = new Date(); $('sun-date').value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  hooks.sigParts.push(() => (state.shadow ? state.shadow.id : 0)); // les ombres changent la couleur des points : reconstruction complète
  $('shadow-on').onchange = () => updateShadows();
  $('sun-date').oninput = $('sun-date').onchange = schedule;
  $('sun-hour').oninput = schedule;
  $('sun-play').onclick = togglePlay;
  readout();
}

export function resetShadows() {
  if (playing) togglePlay();
  state.shadow = null; state.dsm = null; day = null; if ($('sun-day-show')) { $('sun-day-show').hidden = true; $('sun-day-legend').hidden = true; $('sun-day-info').textContent = ''; }
}
