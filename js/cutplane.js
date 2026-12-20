// Coupe en direct : plan de la tranche dessiné dans la scène, indications de position et balayage automatique de la tranche.
import { PolygonLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { cutParams } from './cut.js';

let sweeping = 0, sweepRaf = 0;

// Rectangle vertical au centre de la tranche : normale n = (nx, ny), position d, étendue ±half le long de la tangente, de zLo à zHi
export function slicePolygon({ nx, ny, d }, half, zLo, zHi) {
  const cx = nx * d, cy = ny * d, tx = ny, ty = -nx; // tangente = normale tournée de 90°
  return [[cx - tx * half, cy - ty * half, zLo], [cx + tx * half, cy + ty * half, zLo], [cx + tx * half, cy + ty * half, zHi], [cx - tx * half, cy - ty * half, zHi]];
}

function readout() {
  const c = cutParams(), s = state.store;
  $('cut-readout').textContent = c.on && s ? `Tranche de ${c.t} m à ${c.d >= 0 ? '+' : '−'}${Math.abs(c.d)} m du centre, direction ${Math.round(c.a)}°` : '';
}

function layers(k) {
  const c = cutParams(), s = state.store;
  readout();
  if (!c.on || !s) return [];
  const poly = slicePolygon(c, s.radius * 1.2, s.zMin, s.zMax);
  return [new PolygonLayer({
    id: 'cut-plane', data: [{ polygon: poly }], getPolygon: (d) => d.polygon, filled: true, stroked: true,
    getFillColor: [255, 176, 46, 28], getLineColor: [255, 176, 46, 230], getLineWidth: 2, lineWidthUnits: 'pixels',
    modelMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], parameters: { depthCompare: 'always', depthWriteEnabled: false },
  })];
}

function stopSweep() {
  if (!sweeping) return;
  sweeping = 0; cancelAnimationFrame(sweepRaf);
  $('cut-sweep').textContent = '▶ Balayer';
}

function startSweep() {
  if (!state.store) return;
  $('cut-on').checked = true;
  const lo = +$('cut-offset').min, hi = +$('cut-offset').max, token = (sweeping = Date.now());
  $('cut-sweep').textContent = '■ Arrêter';
  const dur = +$('cut-sweep-speed').value * 1000;
  let t0 = performance.now(), from = +$('cut-offset').value, phase = (from - lo) / (hi - lo); // part de la position actuelle
  const tick = (now) => {
    if (sweeping !== token) return;
    const u = (((now - t0) / dur + phase) % 2), tri = u < 1 ? u : 2 - u; // aller-retour
    $('cut-offset').value = Math.round(lo + (hi - lo) * tri);
    hooks.render();
    sweepRaf = requestAnimationFrame(tick); // le rendu complet fixe la cadence : le temps réel, lui, reste exact
  };
  sweepRaf = requestAnimationFrame(tick);
}

export function resetCutPlane() { stopSweep(); }

export function initCutPlane() {
  hooks.layerProviders.push(layers);
  $('cut-sweep').onclick = () => (sweeping ? stopSweep() : startSweep());
  $('cut-on').addEventListener('change', () => { if (!$('cut-on').checked) stopSweep(); });
  for (const id of ['cut-angle', 'cut-thick']) $(id).addEventListener('input', readout);
  $('cut-offset').addEventListener('pointerdown', stopSweep); // un geste sur le curseur reprend la main
  $('viewer').addEventListener('pointerdown', stopSweep);
}
