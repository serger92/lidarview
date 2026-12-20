// Visite virtuelle : un parcours à hauteur d'homme entre les points remarquables de la scène (plus hauts bâtiments, plus grand bâtiment, arbre remarquable),
// avec une pastille d'information sur chacun. S'appuie sur la marche en suivant un parcours.
import { TextLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { groundZ } from './ground.js';
import { fmtM } from './units.js';
import { listBuildings } from './building.js';
import { detectTrees } from './trees.js';
import { setFlightPath } from './flight.js';
import { startWalk, walking, walkPosition } from './walk.js';
import { tr } from './i18n.js';

import { planTour } from './tourplan.js';
export { planTour };

let marks = [];
export function collectPois(s, g, maxN = 6) {
  const groundAt = (x, y) => groundZ(g, x, y), out = [], bl = listBuildings(s, groundAt, 40, 40);
  const byH = [...bl].sort((a, b) => b.height - a.height).slice(0, 3), big = [...bl].sort((a, b) => b.area - a.area)[0];
  for (const b of byH) out.push({ x: b.cx, y: b.cy, r: Math.sqrt(b.area) / 2, kind: 'h', text: `${tr('Bâtiment')} · ${fmtM(b.height, 0)}` });
  if (big && !byH.includes(big)) out.push({ x: big.cx, y: big.cy, r: Math.sqrt(big.area) / 2, kind: 'a', text: `${tr('Grand bâtiment')} · ${Math.round(big.area).toLocaleString('fr-FR')} m²` });
  const tr1 = detectTrees(s, g, { minH: 6 })[0];
  if (tr1) out.push({ x: tr1.x, y: tr1.y, r: tr1.r, kind: 't', text: `${tr('Arbre remarquable')} · ${fmtM(tr1.h, 0)}` });
  return out.slice(0, maxN);
}

function layers(k) {
  if (!marks.length || !walking()) return [];
  const p = walkPosition(); if (!p) return [];
  const near = marks.filter((m) => Math.hypot(m.x - p.x, m.y - p.y) < 90);
  return near.length ? [new TextLayer({
    id: 'vtour', data: near, getPosition: (m) => [m.x, m.y, m.z + 3], getText: (m) => m.text, getSize: 15, sizeUnits: 'pixels', getColor: [255, 255, 255], background: true,
    getBackgroundColor: [20, 22, 28, 220], backgroundPadding: [7, 4], fontFamily: 'system-ui, sans-serif', fontWeight: 600, characterSet: 'auto',
    modelMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], parameters: { depthCompare: 'always' },
  })] : [];
}

export const resetVTour = () => { marks = []; };
export function initVTour() {
  hooks.layerProviders.push(layers);
  $('vt-go').onclick = () => {
    const s = state.store, g = state.ground;
    if (!s || !g) { $('walk-info').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; return; }
    $('walk-info').textContent = 'Préparation de la visite…';
    setTimeout(() => {
      const pois = collectPois(s, g);
      if (pois.length < 2) { $('walk-info').textContent = 'Pas assez de points remarquables dans cette scène.'; return; }
      const route = planTour(pois, { x: 0, y: 0 });
      marks = route.map((r) => ({ x: r.x, y: r.y, z: groundZ(g, r.x, r.y) + 6, text: r.text }));
      setFlightPath([{ x: 0, y: 0 }, ...route.map((r) => r.stop)]);
      startWalk('walk', true);
      hooks.refresh();
    }, 30);
  };
}
