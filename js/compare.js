// Vue comparée : l'écran se partage en deux, nuage coloré selon le mode choisi (à gauche) et même nuage coloré par l'orthophoto IGN (à droite).
// Une seconde instance deck.gl affiche la moitié droite ; les deux caméras sont synchronisées dans les deux sens.
import { Deck, OrbitView, PointCloudLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { classInfo } from './util.js';
import { sampleImage, ensurePhoto, getPhoto, rightPhoto, photoPeriod } from './ortho.js';
import { pointShaded } from './shadow.js';
import { getView, pointSizePx, applyExternalView, colorize, controllerOptions } from './render.js';
import maplibregl from 'maplibre-gl';
import { toWgs, toL93 } from './geo.js';
import { BASEMAPS, CLOUD_MODES, basemap, styleFor, isMapChoice, cloudMode } from './basemaps.js';

let deck2 = null, on = false, colors = null, colorsFor = -1, dataCache = null;
const isGesture = (i) => !!(i && (i.isDragging || i.isPanning || i.isRotating || i.isZooming));

hooks.controllerChanged = () => deck2?.setProps({ controller: controllerOptions() }); // même mode de glissement et mêmes gestes tactiles que la vue principale
function ensureDeck2() {
  if (deck2) return deck2;
  deck2 = new Deck({
    parent: $('viewer2'),
    views: new OrbitView({ orbitAxis: 'Z', fov: 50 }),
    initialViewState: { target: [0, 0, 0], rotationX: 55, rotationOrbit: 0, zoom: -0.4, ...getView() },
    controller: controllerOptions(),
    onViewStateChange: ({ viewState, interactionState }) => { if (isGesture(interactionState)) applyExternalView(viewState); }, // seuls les gestes sur cette moitié pilotent l'autre caméra
    layers: [],
  });
  return deck2;
}

// Couleurs des points affichés à droite (orthophoto ou autre mode), recalculées seulement quand les points ou le mode changent
function orthoColors() {
  const sh = state.shown, s = state.store, img = getPhoto(rightPhoto()), mode = cloudMode(rightMode), key = sh.version + ':' + mode + ':' + rightPhoto() + (img ? 1 : 0);
  if (colors && colorsFor === key && colors.length >= sh.m * 4) return colors;
  const [ox, oy] = s.origin, out = new Uint8Array(sh.m * 4);
  for (let i = 0; i < sh.m; i++) {
    const g = sh.idx[i], j = 4 * i;
    if (mode !== 'ortho') colorize(s, mode, out, g, j, state.ground);
    else if (!img || !sampleImage(img, s.pos[3 * g] + ox, s.pos[3 * g + 1] + oy, out, j)) { const c = classInfo(s.cls[g])[1]; out[j] = c[0]; out[j + 1] = c[1]; out[j + 2] = c[2]; }
    if (state.shadow && pointShaded(state.shadow, s.pos[3 * g], s.pos[3 * g + 1], s.pos[3 * g + 2])) { out[j] *= 0.42; out[j + 1] *= 0.45; out[j + 2] *= 0.55; } // mêmes ombres qu'à gauche
    out[j + 3] = 255;
  }
  colors = out; colorsFor = key;
  return out;
}

// Carte satellite (moitié droite, option) : orthophoto IGN vue du dessus, calée sur la caméra 3D (centre, cap, échelle)
let cmap = null, rightMode = 'cloud';
const ZOOM0 = Math.log2(78271.517); // zoom MapLibre = ZOOM0 + log2(cos lat) + zoom deck (OrbitView : 2^zoom px par mètre à la cible)
const mapZoomFor = (zd, lat) => ZOOM0 + Math.log2(Math.cos(lat * Math.PI / 180)) + zd;
const deckZoomFor = (zm, lat) => zm - ZOOM0 - Math.log2(Math.cos(lat * Math.PI / 180));

function placeMap(vs, animate = false) {
  const s = state.store;
  if (!cmap || !s || !vs?.target) return;
  const [lng, lat] = toWgs.forward([vs.target[0] + s.origin[0], vs.target[1] + s.origin[1]]);
  cmap.jumpTo({ center: [lng, lat], bearing: vs.rotationOrbit || 0, zoom: mapZoomFor(vs.zoom ?? 0, lat), pitch: 0 });
}

function ensureMap() {
  if (cmap) return cmap;
  cmap = new maplibregl.Map({ container: 'cmpmap', style: styleFor(basemap('ortho')), center: [2.35, 46.6], zoom: 5, maxPitch: 0, pitchWithRotate: false, doubleClickZoom: false, attributionControl: false });
  cmap.on('move', (e) => {
    if (!e.originalEvent || !state.store) return; // seuls les gestes de l'utilisateur pilotent la caméra 3D
    const c = cmap.getCenter(), s = state.store, [x, y] = toL93.forward([c.lng, c.lat]), v = getView();
    applyExternalView({ ...v, target: [x - s.origin[0], y - s.origin[1], v.target[2]], rotationOrbit: cmap.getBearing(), zoom: deckZoomFor(cmap.getZoom(), c.lat) });
  });
  return cmap;
}

// Étiquette de la moitié droite
function updateTags() {
  const b = isMapChoice(rightMode) ? basemap(rightMode.slice(4)) : null, p = photoPeriod(rightPhoto());
  $('cmp-tag-b').textContent = b ? b.label : rightMode === 'cloud' ? (p.id === 'now' ? 'Orthophoto IGN' : `Photo aérienne ${p.label}`) : (CLOUD_MODES.find((m) => m[0] === rightMode)?.[1] || 'Orthophoto IGN');
}
let mapShown = null; // fond actuellement chargé dans la carte de droite
function applyRightMode() {
  const map = on && isMapChoice(rightMode), b = map ? basemap(rightMode.slice(4)) : null;
  $('viewer2').classList.toggle('as-map', map);
  updateTags();
  $('photo-right-row').hidden = !(on && rightMode === 'cloud');
  if (on && rightMode === 'cloud') ensurePhoto(rightPhoto()).then(() => refreshCompare());
  $('cmp-attrib').textContent = b ? b.attribution : '';
  if (map) {
    ensureMap();
    if (mapShown !== b.id) { cmap.setStyle(styleFor(b)); mapShown = b.id; }
    setTimeout(() => { cmap.resize(); placeMap(getView()); }, 30);
    deck2?.setProps({ layers: [] });
  } else { dataCache = null; refreshCompare(); }
}


// Le MÊME objet de données tant que les points ne changent pas : sinon deck.gl renvoie tous les points au GPU à chaque rafraîchissement (clignotement)
const rightKey = () => rightMode + ':' + rightPhoto() + (getPhoto(rightPhoto()) ? 1 : 0);
function dataFor(sh) {
  if (dataCache && dataCache.version === sh.version && dataCache.pos === sh.pos && dataCache.m === sh.m && dataCache.mode === rightKey()) return dataCache.data;
  const data = { length: sh.m, attributes: { getPosition: { value: sh.pos, size: 3 }, getColor: { value: orthoColors(), size: 4 } } };
  dataCache = { version: sh.version, pos: sh.pos, m: sh.m, mode: rightKey(), data };
  return data;
}

export function refreshCompare() {
  if (!on || !deck2 || !state.store || !state.shown || isMapChoice(rightMode) || (rightMode === 'cloud' && !getPhoto(rightPhoto()))) return;
  const sh = state.shown, k = +$('zscale').value;
  deck2.setProps({
    layers: [new PointCloudLayer({
      id: 'cmp-points', data: dataFor(sh),
      pointSize: pointSizePx(), sizeUnits: 'pixels', material: false, modelMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1],
      updateTriggers: { getPosition: [sh.version, k], getColor: [sh.version] },
    })],
  });
}

// Rideau : la seconde vue prend toute la largeur et n'est visible qu'à droite de la séparation (clip-path) ; les deux caméras restant identiques, le même point reste sous la barre
function applyCurtain() {
  document.body.classList.toggle('curtain', on && $('compare-curtain').checked);
  setTimeout(() => { cmap?.resize(); if (cmap && isMapChoice(rightMode)) placeMap(getView()); window.dispatchEvent(new Event('resize')); hooks.viewChanged(); }, 30);
}

export function setCompare(want) {
  if (want === on) return;
  on = want;
  document.body.classList.toggle('compare', on);
  $('compare-right-row').hidden = !on; if (!on) $('photo-right-row').hidden = true;
  $('compare-curtain-row').hidden = !on;
  applyCurtain();
  if (on) {
    ensureDeck2().setProps({ initialViewState: { ...getView() } });
    ensurePhoto(rightPhoto()).then(() => refreshCompare());
    refreshCompare();
    applyRightMode();
  } else {
    colors = null; colorsFor = -1; dataCache = null;
    deck2?.setProps({ layers: [] });
  }
  state.deck?.redraw('compare');
}

// Séparation déplaçable : la position (fraction de la largeur) est portée par la variable CSS --split
function initSplit() {
  const bar = $('cmp-split'), root = document.documentElement.style;
  const set = (f) => { root.setProperty('--split', (Math.min(0.85, Math.max(0.15, f)) * 100).toFixed(2) + '%'); cmap?.resize(); window.dispatchEvent(new Event('resize')); hooks.viewChanged(); };
  bar.addEventListener('pointerdown', (e) => { bar.setPointerCapture(e.pointerId); bar.classList.add('drag'); document.body.classList.add('cmp-dragging'); e.preventDefault(); });
  bar.addEventListener('pointermove', (e) => { if (bar.hasPointerCapture(e.pointerId)) set(e.clientX / innerWidth); });
  const end = (e) => { bar.classList.remove('drag'); document.body.classList.remove('cmp-dragging'); if (bar.hasPointerCapture(e.pointerId)) bar.releasePointerCapture(e.pointerId); cmap?.resize(); };
  bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  bar.addEventListener('dblclick', () => set(0.5));
}

export function initCompare() {
  initSplit();
  hooks.mirrorView = (vs) => { if (on && deck2) deck2.setProps({ initialViewState: vs }); if (on && isMapChoice(rightMode)) placeMap(vs); };
  hooks.refreshCompare = refreshCompare;
  // sélecteur de la moitié droite : modes du nuage, puis fonds de carte groupés
  const sel = $('compare-right'), nuage = document.createElement('optgroup');
  nuage.label = 'Nuage de points';
  for (const [v, t] of CLOUD_MODES) nuage.append(new Option(t, v));
  sel.append(nuage);
  for (const g of [...new Set(BASEMAPS.map((b) => b.group))]) {
    const og = document.createElement('optgroup'); og.label = g;
    for (const b of BASEMAPS.filter((x) => x.group === g)) og.append(new Option(b.label, 'map:' + b.id));
    sel.append(og);
  }
  $('compare-on').onchange = () => setCompare($('compare-on').checked);
  $('compare-curtain').onchange = applyCurtain;
  // Préréglage « avant / après » : photo actuelle à gauche, photo la plus ancienne à droite, en rideau
  $('compare-beforeafter').onclick = () => {
    const set = (id, v) => { $(id).value = v; $(id).dispatchEvent(new Event('change')); };
    set('color', 'ortho'); set('photo-left', 'now');
    if (!$('compare-on').checked) { $('compare-on').checked = true; setCompare(true); }
    set('compare-right', 'cloud'); set('photo-right', '1950');
    $('compare-curtain').checked = true; applyCurtain();
  };
  $('compare-right').onchange = () => { rightMode = $('compare-right').value; applyRightMode(); };
  $('photo-right').onchange = () => { dataCache = null; colors = null; ensurePhoto(rightPhoto()).then(() => { updateTags(); refreshCompare(); }); updateTags(); refreshCompare(); };
}
