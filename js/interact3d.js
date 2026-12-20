// Interactions directes avec le nuage 3D : infobulle au survol d'un point, double-clic pour tourner autour d'un point.
import { massingDrawing } from './massing.js';
import { earthworkDrawing } from './earthwork.js';
import { PointCloudLayer } from 'deck.gl';
import { $, classInfo, fmtLL } from './util.js';
import { toWgs } from './geo.js';
import { gmapsOn, openGoogleMaps } from './gmaps.js';
import { cardOn, setCard, showCard } from './address.js';
import { flightDrawing } from './flight.js';
import { state, hooks } from './state.js';
import { selectBuilding, selectInRing, buildingHeight } from './building.js';
import { ensureBuildings, buildingAt } from './vectors.js';
import { groundZ, slopeAt } from './ground.js';
import { pickPoint, isMeasuring } from './measure.js';
import { fmtM } from './units.js';
import { focusView } from './render.js';

let selected = null; // { positions: Float32Array } : points du bâtiment sélectionné

export function clearBuilding() {
  if (!selected) return;
  selected = null;
  $('pointinfo').hidden = true;
  hooks.refresh();
}

let pickToken = 0;
function pickBuilding(x, y) {
  const s = state.store, p = pickPoint(x, y, 6), token = ++pickToken;
  const gi = p && state.shown.idx[p.i];
  const sel = p && selectBuilding(s, gi);
  if (!sel) { clearBuilding(); return; }
  showSelection(sel, null);
  // Affinement : l'emprise BD TOPO sépare des bâtiments mitoyens et donne une hauteur de référence
  const [ox, oy] = s.origin;
  ensureBuildings().then(() => {
    if (token !== pickToken || !selected) return;
    const b = buildingAt(p.x + ox, p.y + oy);
    if (!b) { showSelection(sel, { note: 'aucune emprise BD TOPO ici' }); return; }
    const ref = selectInRing(s, b.ring.map(([bx, by]) => [bx - ox, by - oy]));
    showSelection(ref.indices.length >= 15 ? ref : sel, { bdtopo: b.h, footprint: ref.indices.length >= 15 });
  });
}

function showSelection(sel, info) {
  const s = state.store, oz = s.origin[2];
  const pos = new Float32Array(sel.indices.length * 3);
  sel.indices.forEach((i, o) => pos.set(s.pos.subarray(3 * i, 3 * i + 3), 3 * o));
  selected = { positions: pos, n: sel.indices.length };
  const step = Math.max(1, Math.floor(sel.indices.length / 800)), zs = [], gs = []; // échantillon de ≤ 800 points
  for (let o = 0; o < sel.indices.length; o += step) { zs.push(pos[3 * o + 2]); gs.push(state.ground ? groundZ(state.ground, pos[3 * o], pos[3 * o + 1]) : sel.zMin); }
  const { roof, height } = buildingHeight(zs, gs);
  const bd = info?.bdtopo > 0 ? info.bdtopo : null;
  const source = !info ? 'chargement de l\'emprise BD TOPO…' : info.footprint ? 'emprise BD TOPO' : info.note || 'points connectés';
  $('pointinfo').innerHTML = `<div><i style="background:rgb(${classInfo(6)[1]})"></i><b>Bâtiment sélectionné</b></div>` +
    `<table><tr><td>Hauteur (LiDAR)</td><td>≈ ${fmtM(height, 1)}</td></tr>` +
    (bd ? `<tr><td>Hauteur (BD TOPO)</td><td>${fmtM(bd, 1)}</td></tr>` : '') +
    `<tr><td>Altitude du toit</td><td>≈ ${fmtM((roof + oz), 1)}</td></tr>` +
    `<tr><td>Emprise</td><td>≈ ${Math.round(sel.area)} m²</td></tr>` +
    `<tr><td>Points</td><td>${sel.indices.length.toLocaleString('fr-FR')}</td></tr></table><small>${source} · clic ailleurs ou Échap pour désélectionner</small>`;
  $('pointinfo').hidden = false;
  hooks.refresh();
}

function layers(k) {
  if (!selected) return [];
  return [new PointCloudLayer({
    id: 'building-sel', data: { length: selected.n, attributes: { getPosition: { value: selected.positions, size: 3 } } },
    getColor: [255, 176, 46, 255], pointSize: 4, sizeUnits: 'pixels', material: false, modelMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1],
    parameters: { depthCompare: 'always', depthWriteEnabled: false },
  })];
}

const IDLE_MS = 110; // l'infobulle apparaît quand la souris s'arrête (le picking parcourt tous les points affichés)
let timer = 0;

function hide() { clearTimeout(timer); $('hovertip').hidden = true; }

function show(x, y) {
  const s = state.store, tip = $('hovertip');
  if (!s || !state.shown || $('viewer').hidden) return;
  const p = pickPoint(x, y, 6);
  if (!p) { tip.hidden = true; return; }
  const gi = state.shown.idx[p.i], oz = s.origin[2], Z = p.z + oz;
  const [name, rgb] = classInfo(s.cls[gi]);
  const gz = state.ground ? groundZ(state.ground, p.x, p.y) + oz : null;
  const X = p.x + s.origin[0], Y = p.y + s.origin[1], [lon, lat] = toWgs.forward([X, Y]);
  const row = (k, v) => `<tr><td>${k}</td><td>${v}</td></tr>`;
  tip.innerHTML = `<i style="background:rgb(${rgb})"></i><b>${name}</b>` +
    `<table>${row('Latitude', lat.toFixed(6) + '° ' + (lat >= 0 ? 'N' : 'S'))}${row('Longitude', lon.toFixed(6) + '° ' + (lon >= 0 ? 'E' : 'O'))}` +
    `${row('Altitude', fmtM(Z, 1))}` + (gz != null ? row('Hauteur / sol', fmtM((Z - gz), 1)) : '') +
    (state.ground ? row('Pente du sol', slopeAt(state.ground, p.x, p.y).toFixed(0) + '°') : '') +
    `${row('Lambert-93', X.toFixed(1) + ', ' + Y.toFixed(1))}</table>`;
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.min(x + 16, innerWidth - w - 8) + 'px'; // reste dans la fenêtre
  tip.style.top = Math.min(y + 16, innerHeight - h - 8) + 'px';
}

export function initInteract3D() {
  const v = $('viewer');
  hooks.layerProviders.push(layers);
  // clic (pas un glissement) sans outil de mesure : sélectionne le bâtiment sous le curseur
  let down = null;
  v.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  v.addEventListener('pointerup', (e) => {
    if (!down || isMeasuring() || flightDrawing() || massingDrawing() || earthworkDrawing() || !state.store) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t;
    down = null;
    if (moved > 5 || dt > 600) return;
    if (gmapsOn()) { // mode Google Maps : ouvre le point du nuage sous le curseur
      const p = pickPoint(e.clientX, e.clientY, 8);
      if (!p) { $('status').textContent = 'Aucun point sous le curseur : clique plus près du nuage.'; return; }
      const [lon, lat] = toWgs.forward([p.x + state.store.origin[0], p.y + state.store.origin[1]]);
      openGoogleMaps(lat, lon);
      return;
    }
    if (cardOn()) { const p = pickPoint(e.clientX, e.clientY, 8); if (p) showCard(p.x, p.y); setCard(false); return; }
    pickBuilding(e.clientX, e.clientY);
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !isMeasuring()) clearBuilding(); });
  v.addEventListener('pointermove', (e) => {
    clearTimeout(timer);
    $('hovertip').hidden = true;
    if (e.buttons) return; // pas pendant une rotation ou un déplacement à la souris
    timer = setTimeout(() => show(e.clientX, e.clientY), IDLE_MS);
  });
  for (const ev of ['pointerleave', 'pointerdown', 'wheel']) v.addEventListener(ev, hide, { passive: true });

  // Double-clic : la caméra se recentre sur le point visé (les rotations se font ensuite autour de lui).
  // Avec un outil de mesure actif, le double-clic garde son rôle (ex. terminer une surface).
  v.addEventListener('dblclick', (e) => {
    if (isMeasuring() || !state.store) return;
    const p = pickPoint(e.clientX, e.clientY, 8);
    if (p) focusView(p);
  });
}
