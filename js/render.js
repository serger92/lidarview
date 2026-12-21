// Rendu 3D (deck.gl) : nuage de points, caméra, coordonnées sous la souris.
import { Deck, OrbitView, PointCloudLayer, LinearInterpolator } from 'deck.gl';
import { $, classInfo, fmtLL, showCoords, isSafePalette, motionMs } from './util.js';
import { state, hooks } from './state.js';
import { toWgs } from './geo.js';
import { groundZ, slopeAt } from './ground.js';
import { ramp, gradientCss } from './colors.js';
import { adv, rampOf, heightRange, lightDir, litFactor, gridNormalInto, lightGrid, stretchZ, advSig } from './adv.js';
import { visibleMask, cutParams, altParams, vegKeep, perFrame } from './cut.js';
import { newBuffers, appendVisible, canAppend } from './pointbuild.js';
import { pointShaded } from './shadow.js';
import { sampleImage, ensurePhoto, getPhoto, leftPhoto, lumRange, applyLumFilter } from './ortho.js';
import { schedulePlan } from './loader.js';
import { scanProps, scan } from './scan.js';
import { ScanExtension } from './scanext.js';
import { initEdl, syncEdl, edlBeforeRender, edlAfterRender } from './edl.js';

const zScaleMatrix = (k) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
const fitZoom = (r) => Math.log2(Math.min(innerWidth, innerHeight) / (2.4 * r));

// Options du contrôleur de caméra (inertie et vitesse du zoom réglables dans les options avancées)
// Tactile : pincement = zoom (touchZoom), deux doigts = rotation (touchRotate, ancien nom de multiTouchDrag: 'rotate' dans deck.gl 9.4 : les deux sont donnés) ; un doigt = dragMode
let dragMode = 'rotate'; // 'rotate' | 'pan' : effet du glissement à un doigt (ou du bouton gauche de la souris)
export const controllerOptions = () => ({ keyboard: false, doubleClickZoom: false, inertia: adv.inertia > 0 ? adv.inertia : false, scrollZoom: { speed: adv.zoomSpeed, smooth: adv.inertia > 0 }, touchZoom: true, touchRotate: true, multiTouchDrag: 'rotate', dragMode });
export const getDragMode = () => dragMode;
// Change le mode de glissement ; le contrôleur n'est pas réactivé s'il a été coupé volontairement (marche : walk.js met controller à false et relira ces options en sortant)
export function setDragMode(mode) {
  dragMode = mode === 'pan' ? 'pan' : 'rotate';
  if (state.deck && state.deck.props.controller) state.deck.setProps({ controller: controllerOptions() });
  hooks.controllerChanged?.(); // vue comparée
}

// Vue orbitale : champ de vision, projection et plans de coupe (marche : plans fixés par setDepthRange ; sinon coupe avant/arrière des options avancées)
let walkDepth = {};
export function makeView() {
  const walking = !!walkDepth.near, fov = walking ? 50 : adv.fov, h = 0.5 / Math.tan((fov * Math.PI) / 360), o = { orbitAxis: 'Z', fov, orthographic: $('ortho')?.checked };
  if (!o.orthographic && !walking) { if (adv.nearCut > 0) o.near = adv.nearCut * h; if (adv.farCut > 0) o.far = Math.max(adv.farCut, adv.nearCut + 0.1) * h; } // en fractions de la distance à la cible
  return new OrbitView({ ...o, ...walkDepth });
}
export const applyViews = () => state.deck?.setProps({ views: makeView() });

let moving = false, moveTimer = 0;
// Mode qualité / vitesse : pendant un geste, seule une part des points est dessinée ; le détail complet revient à l'arrêt
function noteMotion() {
  if (!adv.quality) return;
  if (!moving) { moving = true; refreshLayers(); }
  clearTimeout(moveTimer);
  moveTimer = setTimeout(() => { moving = false; refreshLayers(); }, 220);
}

export function ensureDeck() {
  if (state.deck) return state.deck;
  state.deck = new Deck({
    parent: $('viewer'),
    views: makeView(),
    initialViewState: { target: [0, 0, 0], rotationX: 55, rotationOrbit: 0, zoom: -0.4 },
    controller: controllerOptions(), // le double-clic recentre sur un point (interact3d.js)
    // (les touches sont gérées par navpad3d.js : déplacer, pivoter, zoomer)
    onViewStateChange: ({ viewState, interactionState }) => {
      const gesture = interactionState?.isDragging || interactionState?.isPanning || interactionState?.isRotating || interactionState?.isZooming;
      let vs = viewState;
      if (gesture && (adv.lockTilt || adv.lockRot || adv.rotSens !== 1)) { // verrous d'axes et sensibilité de rotation (relatifs à la vue avant le geste)
        vs = { ...viewState };
        if (adv.lockTilt) vs.rotationX = view.rotationX; else vs.rotationX = view.rotationX + (viewState.rotationX - view.rotationX) * adv.rotSens;
        if (adv.lockRot) vs.rotationOrbit = view.rotationOrbit; else vs.rotationOrbit = view.rotationOrbit + (viewState.rotationOrbit - view.rotationOrbit) * adv.rotSens;
      }
      if (performance.now() > animUntil) view = pickView(vs);
      schedulePlan(250); hooks.viewChanged();
      if (gesture) { hooks.mirrorView(vs); noteMotion(); } // gestes : la 2e caméra suit
      return vs;
    }, // pendant une animation, les valeurs intermédiaires ne remplacent pas la vue visée
    onDeviceInitialized: (device) => queueMicrotask(() => initEdl(device)),
    onBeforeRender: edlBeforeRender,
    onAfterRender: () => { edlAfterRender(); for (const f of afterRender) f(); },
    layers: [],
  });
  return state.deck;
}

// ---------- Caméra ----------
const VIEW_KEYS = ['target', 'zoom', 'rotationX', 'rotationOrbit', 'minZoom', 'maxZoom'];
const pickView = (v) => Object.fromEntries(VIEW_KEYS.filter((k) => v[k] !== undefined).map((k) => [k, v[k]]));
let view = { target: [0, 0, 0], rotationX: 55, rotationOrbit: 0, zoom: -0.4 }; // vue visée : dernier geste ou dernière demande des boutons
let animUntil = 0; // fin de l'animation en cours (les clics rapides s'additionnent au lieu de repartir d'une valeur intermédiaire)
const MOVE = new LinearInterpolator(['target', 'zoom', 'rotationX', 'rotationOrbit']);

// Applique une vue ; `ms` > 0 anime la transition
function applyView(v, ms = 0) {
  ms = motionMs(ms);
  view = { ...view, ...v };
  animUntil = ms ? performance.now() + ms + 100 : 0;
  const vs = ms ? { ...view, transitionDuration: ms, transitionInterpolator: MOVE } : { ...view };
  state.deck.setProps({ initialViewState: vs });
  hooks.mirrorView(vs);
  schedulePlan(300);
  hooks.viewChanged();
}
const defaultView = (s) => ({ target: [0, 0, (s.zMax + s.zMin) / 2], rotationX: 55, rotationOrbit: 0, zoom: fitZoom(s.radius), minZoom: -9, maxZoom: 8 });

// Vue courante (copie) et déplacement animé vers une vue enregistrée
// Vue imposée par la seconde caméra (geste sur la moitié droite de la vue comparée)
export function applyExternalView(vs) {
  view = pickView(vs);
  state.deck.setProps({ initialViewState: { ...view } });
  schedulePlan(250); hooks.viewChanged();
}
export const getView = () => JSON.parse(JSON.stringify(view));
export const goToView = (v, ms = 0) => state.store && applyView(JSON.parse(JSON.stringify(v)), ms);

// Cadre la caméra sur le nuage la première fois
export function fitOnce(s) {
  if (state.fitted) return;
  state.fitted = true;
  applyView(defaultView(s));
}

export function setView(v) {
  applyView({ ...defaultView(state.store), ...v });
}

// Boutons du pavé 3D
export function nudgeView({ orbit = 0, tilt = 0, zoom = 0, ms = 300 }) {
  if (!state.store) return;
  applyView({
    rotationOrbit: (view.rotationOrbit ?? 0) + orbit,
    rotationX: Math.min(90, Math.max(0, (view.rotationX ?? 55) + tilt)),
    zoom: Math.min(view.maxZoom ?? 8, Math.max(view.minZoom ?? -9, (view.zoom ?? 0) + zoom)),
  }, ms);
}

// Déplace la caméra (sa cible) dans le plan du sol, dans le sens de l'écran : fx > 0 = vers la droite, fy > 0 = vers le haut.
// Un pas vaut `PAN_STEP` de la largeur / hauteur de la vue, quel que soit le zoom ou l'orientation.
const PAN_STEP = 0.22;
export function panView(fx, fy, ms = 250) {
  const { deck, store } = state;
  const vp = deck?.getViewports()[0];
  if (!store || !vp) return;
  const t = view.target ?? [0, 0, 0], W = vp.width, H = vp.height;
  const at = (x, y) => vp.unproject([x, y], { targetZ: t[2] }); // point du plan de la cible sous un pixel
  const c = at(W / 2, H / 2), r = at(W / 2 + W * PAN_STEP, H / 2), u = at(W / 2, H / 2 - H * PAN_STEP);
  if (![c, r, u].every((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]))) return;
  const lim = store.radius * 1.1; // on ne s'éloigne pas du nuage
  const x = Math.min(lim, Math.max(-lim, t[0] + (r[0] - c[0]) * fx + (u[0] - c[0]) * fy));
  const y = Math.min(lim, Math.max(-lim, t[1] + (r[1] - c[1]) * fx + (u[1] - c[1]) * fy));
  applyView({ target: [x, y, t[2]] }, ms);
}
// Recentre la caméra sur un point (relatif à l'origine) : on tourne ensuite autour de lui
export function focusView(p, ms = 500) {
  if (!state.store) return;
  const k = +$('zscale').value;
  applyView({ target: [p.x, p.y, p.z * k], zoom: Math.min(view.maxZoom ?? 8, (view.zoom ?? 0) + 0.6) }, ms);
}
export const recenterView = () => state.store && applyView({ target: defaultView(state.store).target }, 400);
export const homeView = () => state.store && applyView(defaultView(state.store), 500);
export const topView = () => state.store && applyView({ rotationX: 90, rotationOrbit: 0 }, 500);
export const northUp = () => state.store && applyView({ rotationOrbit: 0 }, 400);

const applyOrtho = applyViews;
// Profondeur visible (m) à un zoom donné : les plans proche et lointain de deck.gl sont exprimés dans l'unité de la vue (1 m = 2^zoom / hauteur de la vue en pixels).
// Sans réglage (null), on revient aux valeurs par défaut (vue d'ensemble).
export function setDepthRange(range, zoom = 0) {
  const s = 2 ** zoom / (state.deck.height || innerHeight);
  walkDepth = range ? { near: range[0] * s, far: range[1] * s } : {};
  applyViews();
}

// ---------- Couleurs ----------
const rampFor = (mode) => rampOf(mode, isSafePalette());
export const afterRender = []; // appelées juste après chaque image dessinée (le tampon du canvas est alors valide) : enregistrement du film
// Maquette d'architecte : bâtiments crème, sol sable, végétation douce, eau pâle ; la lumière et le relief EDL font le reste
const MAQUETTE = { 2: [208, 194, 166], 6: [250, 247, 240], 9: [150, 190, 218], 3: [168, 196, 140], 4: [146, 184, 126], 5: [124, 168, 112], 17: [226, 222, 214], other: [226, 222, 214] };
// Constantes d'un rendu pour colorize, calculées une fois et non par point : mode effectif, rampe, bornes d'altitude, photo et filtre de luminosité
export function colorContext(s, mode, g) {
  if ((mode === 'agl' || mode === 'slope') && !g) mode = 'height'; // le sol n'est connu qu'une fois la vue complète
  const c = { kind: mode, stops: null, lo: 0, span: 1, photo: null, lumLo: 0, lumHi: 1 };
  if (mode === 'maquette' || mode === 'class' || mode === 'intensity' || (mode === 'rgb' && s.hasRgb)) return c;
  if (mode === 'ortho' && (c.photo = getPhoto(leftPhoto()))) { const r = lumRange(); c.lumLo = r[0]; c.lumHi = r[1]; return c; }
  if (mode === 'agl' || mode === 'slope') { c.stops = rampFor(mode).stops; return c; }
  const [lo, hi] = heightRange(s);
  c.kind = 'height'; c.stops = rampFor('height').stops; c.lo = lo; c.span = hi - lo || 1;
  return c;
}
// Appels successifs sans contexte dans une même tâche (compare.js) : le contexte est partagé, puis oublié à la fin de la tâche
let burst = null;
function burstContext(s, mode, g) {
  if (!burst || burst.s !== s || burst.mode !== mode || burst.g !== g) { burst = { s, mode, g, c: colorContext(s, mode, g) }; queueMicrotask(() => { burst = null; }); }
  return burst.c;
}
export function colorize(s, mode, out, i, j, g, c = burstContext(s, mode, g)) {
  const kind = c.kind;
  if (kind === 'maquette') {
    const q = MAQUETTE[s.cls[i]] || MAQUETTE.other; out[j] = q[0]; out[j + 1] = q[1]; out[j + 2] = q[2];
  } else if (kind === 'class') {
    const q = classInfo(s.cls[i])[1]; out[j] = q[0]; out[j + 1] = q[1]; out[j + 2] = q[2];
  } else if (kind === 'rgb') {
    out[j] = s.rgb[3 * i]; out[j + 1] = s.rgb[3 * i + 1]; out[j + 2] = s.rgb[3 * i + 2];
  } else if (kind === 'intensity') {
    const v = Math.sqrt(s.inten[i] / s.maxInten) * 255; out[j] = out[j + 1] = out[j + 2] = v;
  } else if (kind === 'ortho') {
    if (!sampleImage(c.photo, s.pos[3 * i] + s.origin[0], s.pos[3 * i + 1] + s.origin[1], out, j)) { const q = classInfo(s.cls[i])[1]; out[j] = q[0]; out[j + 1] = q[1]; out[j + 2] = q[2]; } // hors de l'image : couleur de classe
    else applyLumFilter(out, j, c.lumLo, c.lumHi);
  } else if (kind === 'agl') {
    ramp(c.stops, s.pos[3 * i + 2] - groundZ(g, s.pos[3 * i], s.pos[3 * i + 1]), out, j);
  } else if (kind === 'slope') {
    ramp(c.stops, slopeAt(g, s.pos[3 * i], s.pos[3 * i + 1]), out, j);
  } else {
    ramp(c.stops, (s.pos[3 * i + 2] - c.lo) / c.span, out, j);
  }
}

// Légende des modes continus (altitude, hauteur au-dessus du sol, pente)
function updateLegend() {
  const mode = $('color').value, r = rampFor(mode), box = $('legend'), s = state.store;
  box.hidden = !r || !s;
  if (box.hidden) return;
  $('legend-bar').style.background = gradientCss(r.stops);
  const oz = s.origin[2], last = r.stops[r.stops.length - 1][0], u = r.unit;
  const hr = heightRange(s), [lo, hi] = mode === 'height' ? [Math.round(oz + hr[0]), Math.round(oz + hr[1])] : [0, last];
  $('legend-lo').textContent = `${lo} ${u}`;
  $('legend-hi').textContent = `${hi}${mode === 'height' ? '' : '+'} ${u}`;
  $('legend-title').textContent = r.title;
}

// ---------- Données et calques ----------
let buf = null; // tampons de points affichés (voir pointbuild.js)
let pointData = null; // { data, m, version } : même objet tant que les points ne changent pas (pas de ré-upload GPU)
let version = 0;
// Retour à la carte : rend les tampons de points (ils référencent les positions du nuage)
export function releasePoints() { buf = null; pointData = null; }

// Signature de tout ce qui détermine quels points sont affichés et de quelle couleur (hors ajout de points)
const ids = new WeakMap(); let nextId = 1;
const idOf = (o) => (o ? (ids.get(o) ?? (ids.set(o, nextId++), ids.get(o))) : 0);
function signature(s) {
  const alt = altParams(), cut = cutParams();
  return JSON.stringify([$('color').value, [...state.hidden].sort(), alt.on && [alt.lo, alt.hi], cut.on && [cut.a, cut.d, cut.t], ['agl', 'slope'].includes($('color').value) ? idOf(state.ground) : 0, $('color').value === 'ortho' ? [idOf(getPhoto(leftPhoto())), ...lumRange()] : 0, vegKeep(), advSig(), ...hooks.sigParts.map((f) => f())]);
}
state.renderStats = [];

function buildPointData() {
  const s = state.store, mode = $('color').value, g = state.ground, t0 = performance.now();
  updateLegend();
  if (mode === 'ortho' && !getPhoto(leftPhoto())) ensurePhoto(leftPhoto()); // couleurs de classe en attendant l'image
  const sig = signature(s), inc = canAppend(buf, s, sig);
  if (!inc) buf = newBuffers(Math.max(16, Math.ceil(s.n * 0.6)));
  const from = inc ? buf.from : 0;
  const mask = visibleMask(s, from);
  const sh = state.shadow;
  const m0 = buf.m, lg = adv.light ? lightGrid(s, g) : null;
  const ctx = colorContext(s, mode, g), L = lg && lightDir(adv.lightAz, adv.lightEl, adv.ambient), n = [0, 0, 1]; // constantes du rendu : rien n'est alloué par point
  buf = appendVisible(buf, s, mask, (i, out, j) => {
    colorize(s, mode, out, i, j, g, ctx);
    if (lg) { gridNormalInto(lg, s.pos[3 * i], s.pos[3 * i + 1], n); const f = litFactor(L, n[0], n[1], n[2]); out[j] = Math.min(255, out[j] * f); out[j + 1] = Math.min(255, out[j + 1] * f); out[j + 2] = Math.min(255, out[j + 2] * f); }
    if (sh && pointShaded(sh, s.pos[3 * i], s.pos[3 * i + 1], s.pos[3 * i + 2])) { out[j] *= 0.42; out[j + 1] *= 0.45; out[j + 2] *= 0.55; } // ombre : plus sombre, légèrement bleutée
  });
  if (g && (adv.vegZ !== 1 || adv.bldZ !== 1)) { // étirement vertical par classe : la hauteur au-dessus du sol est multipliée
    for (let q = m0; q < buf.m; q++) {
      const c = s.cls[buf.idx[q]], f = c >= 3 && c <= 5 ? adv.vegZ : c === 6 ? adv.bldZ : 1;
      if (f !== 1) buf.pos[3 * q + 2] = stretchZ(buf.pos[3 * q + 2], groundZ(g, buf.pos[3 * q], buf.pos[3 * q + 1]), f);
    }
  }
  buf.sig = sig;
  state.shown = { pos: buf.pos, idx: buf.idx, m: buf.m, version: version + 1 }; // sert au picking (mesures)
  pointData = { data: { length: buf.m, attributes: { getPosition: { value: buf.pos, size: 3 }, getColor: { value: buf.col, size: 4 } } }, m: buf.m, version: ++version };
  state.renderStats.push({ incremental: inc, ms: +(performance.now() - t0).toFixed(1), n: buf.m });
  if (state.renderStats.length > 30) state.renderStats.shift();
}

// Taille en pixels : réglée à la main, ou automatique d'après la densité de points visibles à l'écran
export function pointSizePx() {
  if (!$('size-auto').checked) return +$('size').value;
  const deck = state.deck, vis = Math.max(state.session?.visPts || pointData?.m || 1, 1);
  return Math.min(7, Math.max(1, 1.25 * Math.sqrt((deck.width * deck.height) / vis)));
}

export function render() {
  if (!state.store) return;
  ensureDeck();
  buildPointData();
  refreshLayers();
}

// Points carrés : même calque, le test de rayon du fragment devient un test de carré de même aire
class SquarePointCloudLayer extends PointCloudLayer {
  getShaders() { const s = super.getShaders(); return { ...s, fs: s.fs.replace('float distToCenter = length(unitPosition);', 'float distToCenter = max(abs(unitPosition.x), abs(unitPosition.y)) * 1.128;') }; }
}
SquarePointCloudLayer.layerName = 'SquarePointCloudLayer';
SquarePointCloudLayer.defaultProps = PointCloudLayer.defaultProps;

const scanExt = new ScanExtension();
// Balayage LiDAR : filtre des points par distance au centre (voir scan.js)
function scanExtra(k) {
  const sp = scanProps(pointData.m), at = pointData.data.attributes;
  if (sp) at.getScanDist = { value: sp.dist, size: 1 }; else if (at.getScanDist) delete at.getScanDist;
  return { updateTriggers: { getPosition: [pointData.version, k], getColor: [pointData.version], getScanDist: [sp ? scan.start : 0] }, extensions: [scanExt], scanOn: sp ? 1 : 0, scanRadius: sp ? sp.radius : 0, scanWidth: sp ? sp.width : 1 };
}

// Reconstruit seulement la liste des calques (taille, relief, tracés, mesures) : léger
export function refreshLayers() {
  if (!state.store || !pointData) return;
  const deck = ensureDeck();
  const k = +$('zscale').value, pm = state.pointMeters || (adv.sizeMode === 'world' ? adv.sizeMeters : 0);
  $('size').disabled = $('size-auto').checked;
  deck.setProps({
    layers: [
      new (adv.shape === 'square' ? SquarePointCloudLayer : PointCloudLayer)({
        id: 'points' + (adv.shape === 'square' ? '-sq' : ''),
        data: pointData.data,
        numInstances: moving ? Math.floor(pointData.m * adv.qualityFrac) : undefined, // mode qualité / vitesse : début du tampon = niveaux grossiers
        pointSize: pm || pointSizePx(),
        sizeUnits: pm ? 'meters' : 'pixels', // à hauteur d'homme (walk.js) ou en mode « perspective » : points de taille réelle, grands près de l'œil
        material: false,
        modelMatrix: zScaleMatrix(k),
        ...scanExtra(k),
      }),
      ...hooks.layerProviders.flatMap((p) => p(k)),
    ],
  });
  hooks.refreshCompare();
}

// ---------- Coordonnées sous la souris : on projette le rayon sur le sol du nuage ----------
function hover3d(e) {
  const { deck, store, ground } = state;
  if (!deck || !store || !ground || $('viewer').hidden) return;
  const vp = deck.getViewports()[0];
  if (!vp) return;
  const k = +$('zscale').value, [ox, oy, oz] = store.origin;
  let z = (store.zMin + store.zMax) / 2, p;
  for (let i = 0; i < 5; i++) { // point fixe : plan à l'altitude z → altitude du sol à cet endroit
    p = vp.unproject([e.clientX, e.clientY], { targetZ: z * k });
    if (!p || !Number.isFinite(p[0])) return;
    z = groundZ(ground, p[0], p[1]);
  }
  if (Math.abs(p[0]) > store.radius * 1.05 || Math.abs(p[1]) > store.radius * 1.05) return;
  const X = p[0] + ox, Y = p[1] + oy;
  const [lon, lat] = toWgs.forward([X, Y]);
  showCoords(`${fmtLL(lat, lon)} · sol ${(z + oz).toFixed(1)} m · L93 ${X.toFixed(0)}, ${Y.toFixed(0)}`, `${lat.toFixed(6)}, ${lon.toFixed(6)}`);
}

export function initRender() {
  hooks.render = render;
  $('veg-keep').onchange = () => render();
  hooks.refresh = refreshLayers;
  hooks.fit = fitOnce;
  $('viewer').addEventListener('pointermove', hover3d);
  for (const id of ['color']) $(id).oninput = render;
  const later = perFrame(refreshLayers); // curseurs : une seule mise à jour des calques par image
  for (const id of ['size', 'size-auto', 'zscale']) $(id).oninput = later;
  $('size-auto').onchange = refreshLayers;
  $('zscale').addEventListener('input', () => schedulePlan(300));
  for (const id of ['budget', 'detail']) $(id).onchange = () => schedulePlan(0);
  $('ortho').onchange = applyOrtho;
  $('edl-on').onchange = syncEdl;
  $('fog').oninput = () => { syncEdl(); state.deck?.redraw('fog'); };
  $('edl-strength').oninput = () => state.deck?.redraw('edl');
  $('view-top').onclick = () => state.store && setView({ rotationX: 90, rotationOrbit: 0 });
  $('view-face').onclick = () => { // on regarde la tranche de face, le long de sa normale
    const s = state.store;
    if (!s) return;
    $('cut-on').checked = true;
    $('ortho').checked = true; applyOrtho();
    setView({ rotationX: 0, rotationOrbit: -cutParams().a, zoom: Math.log2(Math.max(innerWidth, 1) / (s.radius * 2.2 || 1000)) });
    render();
  };
}
