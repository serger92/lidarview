// Carte « terrain constructible » : calcule les notes sur la grille du sol et les affiche en dalles colorées.
import { PointCloudLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { toL93 } from './geo.js';
import { slopeAt } from './ground.js';
import { pointInRing, ringBox } from './geom.js';
import { buildDsm } from './shadow.js';
import { ensureData } from './opendata.js';
import { tr } from './i18n.js';
import { buildScore, scoreColor, scoreSummary } from './buildable.js';

let map = null;

async function compute() {
  try { await compute1(); } finally { $('bld-go').disabled = false; }
}
async function compute1() {
  const s = state.store, g = state.ground; if (!s || !g) return;
  $('bld-info').textContent = tr('Calcul…'); $('bld-go').disabled = true;
  const token = state.loadToken, [plu, sup, risk] = await Promise.all(['plu', 'sup', 'risk'].map(ensureData));
  if (token !== state.loadToken) return;
  const [ox, oy] = s.origin, loc = (it) => it.rings[0].map((c) => { const [X, Y] = toL93.forward(c); return [X - ox, Y - oy]; });
  const polys = (d, kind) => (d?.items || []).filter((i) => i.rings).map((i) => { const r = loc(i); return { r, bb: ringBox(r), kind: i.kind || kind }; });
  const zones = polys(plu, 'zone'), sups = polys(sup, 'sup'), risks = polys(risk, 'risk');
  const riskPts = (risk?.items || []).filter((i) => !i.rings).map((i) => { const [X, Y] = toL93.forward([i.lon, i.lat]); return [X - ox, Y - oy]; }), nearRisk = (x, y) => riskPts.some(([a, b]) => Math.hypot(a - x, b - y) < 50);
  const inside = (list, x, y) => list.find((p) => x >= p.bb[0] && x <= p.bb[2] && y >= p.bb[1] && y <= p.bb[3] && pointInRing(x, y, p.r));
  const dsm = state.dsm || (state.dsm = buildDsm(s, g)), step = Math.max(1, Math.ceil(g.W / 260));
  const pos = [], cols = [], scores = [];
  for (let cy = 1; cy < g.W - 1; cy += step) for (let cx = 1; cx < g.W - 1; cx += step) {
    const k = cy * g.W + cx, gz = g.z[k]; if (Number.isNaN(gz)) continue;
    const x = (cx - g.N + 0.5) * g.cell, y = (cy - g.N + 0.5) * g.cell, z = inside(zones, x, y);
    const sc = buildScore({ slope: slopeAt(g, x, y), occupied: dsm.z[k] - gz > 2.5, zone: z ? z.kind : '', sup: !!inside(sups, x, y), risk: !!inside(risks, x, y) || nearRisk(x, y) });
    scores.push(sc);
    if (dsm.z[k] - gz > 2.5) continue; // bâti ou arbres : la scène les montre déjà, on ne peint que le sol libre
    const c = scoreColor(sc); pos.push(x, y, gz + 0.5); cols.push(c[0], c[1], c[2], 255);
  }
  map = { cell: g.cell * step, n: pos.length / 3, data: { length: pos.length / 3, attributes: { getPosition: { value: Float32Array.from(pos), size: 3 }, getColor: { value: Uint8Array.from(cols), size: 4, normalized: true } } }, for: state.store };
  const sm = scoreSummary(scores), pct = (v) => Math.round((100 * v) / Math.max(1, sm.n));
  $('bld-show').hidden = false; $('bld-on').checked = true; $('bld-legend').hidden = false; $('bld-go').disabled = false;
  $('bld-legend').style.background = 'linear-gradient(90deg, rgb(220,60,50), rgb(220,220,60), rgb(50,220,60))';
  $('bld-info').textContent = tr(`emplacements favorables : ${pct(sm.good)} % · moyens : ${pct(sm.mid)} % · défavorables ou occupés : ${pct(sm.bad)} % (${zones.length ? 'zonage du PLU pris en compte' : 'pas de PLU numérisé ici'}) — indicatif : ne remplace ni un certificat d'urbanisme ni une étude de sol`);
  hooks.refresh();
}

function layers(k) {
  if (!map || map.for !== state.store || !$('bld-on').checked) return [];
  return [new PointCloudLayer({ id: 'buildable', data: map.data, pointSize: map.cell * 0.98, sizeUnits: 'common', material: false, modelMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], opacity: 0.75 })];
}
export function resetBuildable() { map = null; if ($('bld-go')) $('bld-go').disabled = false; if ($('bld-show')) { $('bld-show').hidden = true; $('bld-legend').hidden = true; $('bld-info').textContent = ''; } }
export function initBuildable() {
  hooks.layerProviders.push(layers);
  $('bld-go').onclick = compute; $('bld-on').onchange = () => hooks.refresh();
}
