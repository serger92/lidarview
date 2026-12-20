// Mini-carte de la vue 3D : orthophoto IGN, emprise des dalles chargées et zone vue par la caméra.
// Un clic sur la mini-carte recentre la caméra 3D à cet endroit.
import maplibregl from 'maplibre-gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { toWgs, toL93 } from './geo.js';
import { groundZ } from './ground.js';
import { goToView, getView } from './render.js';

const ORTHO = 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}';
const EMPTY = { type: 'FeatureCollection', features: [] };
let mm = null, ready = false, raf = 0, fittedFor = null, big = false;

// Style de fond : orthophoto IGN (réutilisé par la carte satellite de la vue comparée)
export const orthoStyle = () => ({ version: 8, sources: { o: { type: 'raster', tiles: [ORTHO], tileSize: 256, maxzoom: 19 } }, layers: [{ id: 'o', type: 'raster', source: 'o' }] });

const ICON_EXPAND = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>';
const ICON_SHRINK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10h-6V4M4 14h6v6M14 10l7-7M10 14l-7 7"/></svg>';

// Agrandit / réduit la mini-carte ; agrandie, on peut aussi la déplacer et zoomer pour explorer les alentours
export function setMiniMapBig(on) {
  big = on;
  $('minimap').classList.toggle('big', on);
  const b = $('minimap').querySelector('.mm-btn');
  if (b) { b.innerHTML = on ? ICON_SHRINK : ICON_EXPAND; b.title = on ? 'Réduire la mini-carte (Échap)' : 'Agrandir la mini-carte'; }
  if (mm) { for (const h of ['dragPan', 'scrollZoom']) on ? mm[h].enable() : mm[h].disable(); }
  fittedFor = null; // recadrage sur les dalles à la nouvelle taille
  setTimeout(() => { mm?.resize(); schedule(); }, 60);
}

const lonlat = (x, y) => toWgs.forward([x, y]);
const poly = (pts) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...pts, pts[0]]] } });

function create() {
  mm = new maplibregl.Map({
    container: 'minimap', attributionControl: false, dragRotate: false, pitchWithRotate: false, doubleClickZoom: false, touchZoomRotate: false, keyboard: false,
    style: orthoStyle(),
    center: [2.35, 46.6], zoom: 5,
  });
  mm.dragPan.disable(); mm.scrollZoom.disable(); // réduite : le clic recentre la caméra et la mini-carte suit la scène
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'mm-btn';
  btn.onclick = () => setMiniMapBig(!big);
  mm.getContainer().append(btn);
  setMiniMapBig(false);
  new ResizeObserver(() => mm.resize()).observe($('minimap'));
  mm.on('load', () => {
    for (const id of ['tiles', 'cam']) mm.addSource(id, { type: 'geojson', data: EMPTY });
    mm.addLayer({ id: 'tiles-l', type: 'line', source: 'tiles', paint: { 'line-color': '#7cc4ff', 'line-width': 1.5 } });
    mm.addLayer({ id: 'cam-f', type: 'fill', source: 'cam', paint: { 'fill-color': '#ffb02e', 'fill-opacity': 0.25 } });
    mm.addLayer({ id: 'cam-l', type: 'line', source: 'cam', paint: { 'line-color': '#ffb02e', 'line-width': 2 } });
    ready = true;
    update();
  });
  mm.on('click', (e) => {
    const s = state.store;
    if (!s) return;
    const [x, y] = toL93.forward([e.lngLat.lng, e.lngLat.lat]), [ox, oy] = s.origin;
    const rx = x - ox, ry = y - oy;
    if (Math.abs(rx) > s.radius * 1.1 || Math.abs(ry) > s.radius * 1.1) return;
    const k = +$('zscale').value, z = state.ground ? groundZ(state.ground, rx, ry) : (s.zMin + s.zMax) / 2;
    goToView({ ...getView(), target: [rx, ry, z * k] }, 600);
  });
}

function update() {
  raf = 0;
  const s = state.store, vp = state.deck?.getViewports?.()[0];
  if (!mm || !ready || !s || !vp || $('minimap').hidden) return;
  const [ox, oy] = s.origin;
  const boxes = state.tileBoxes.length ? state.tileBoxes : state.tileBox ? [state.tileBox] : [];
  mm.getSource('tiles').setData({ type: 'FeatureCollection', features: boxes.map(([x0, y0, x1, y1]) => poly([lonlat(x0, y0), lonlat(x1, y0), lonlat(x1, y1), lonlat(x0, y1)])) });
  if (state.tileBox && fittedFor !== state.session) { // cadrage sur les dalles, une fois par session
    fittedFor = state.session;
    const [x0, y0, x1, y1] = state.tileBox, a = lonlat(x0, y0), b = lonlat(x1, y1);
    mm.resize(); mm.fitBounds([a, b], { padding: 18, duration: 0 });
  }
  // zone vue : les coins bas de l'écran et une ligne à 30 % de la hauteur (on évite l'horizon), projetés sur le plan du sol
  const W = vp.width, H = vp.height, k = +$('zscale').value, tz = (s.zMin + s.zMax) / 2 * k;
  const ring = [[0, 0.3 * H], [W, 0.3 * H], [W, H], [0, H]].map(([px, py]) => vp.unproject([px, py], { targetZ: tz }));
  const lim = s.radius * 3;
  const ok = ring.every((p) => p && Number.isFinite(p[0]) && Math.abs(p[0]) < lim && Math.abs(p[1]) < lim);
  mm.getSource('cam').setData(ok ? { type: 'FeatureCollection', features: [poly(ring.map((p) => lonlat(p[0] + ox, p[1] + oy)))] } : EMPTY);
}

const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };

export function showMiniMap(on) {
  $('minimap').hidden = !on;
  if (on && !mm) create();
  if (on) { fittedFor = null; setTimeout(() => { mm?.resize(); schedule(); }, 50); }
}

export function initMiniMap() {
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && big && !e.target.matches?.('input, select, textarea')) setMiniMapBig(false); });
  hooks.viewListeners.push(schedule);
  hooks.tilesChanged = ((prev) => () => { prev(); schedule(); })(hooks.tilesChanged);
}
