// Volume de projet : on dessine l'emprise d'un bâtiment ou d'une extension dans la vue 3D, on lui donne une hauteur,
// et l'on voit son volume, ses chiffres clés, son ombre portée (sol plan) et les bâtiments voisins que cette ombre touche.
// Esquisse indicative : toit plat, aucune règle d'urbanisme. Les calculs sont dans massingcore.js.
import { PolygonLayer, PathLayer, ScatterplotLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { toWgs } from './geo.js';
import { groundZ } from './ground.js';
import { fmtM, fmtArea, fmtLen } from './units.js';
import { pickPoint, tapGuard } from './measure.js';
import { sunPosition, parisToUtc } from './sun.js';
import { ensureBuildings } from './vectors.js';
import { takeDraw, dropDraw } from './drawlock.js';
import { normalizeRing, rectRing, viewAngle, sampleGround, baseAltitude, massingFigures, shadowRing, shadedCount, solarNoon, gridConvergence, MIN_SUN } from './massingcore.js';

let vols = []; // [{ id, ring [[x, y]] relatif à l'origine, zs (altitudes des sommets cliqués), h, baseMode, baseAlt (altitude réelle saisie), color, opacity, base, fig, shadows }]
let sel = -1; // volume dont les réglages sont affichés
let mode = null; // tracé en cours : 'poly' | 'rect'
let draft = []; // sommets cliqués { x, y, z }
let nbrs = null; // emprises BD TOPO des bâtiments voisins, relatives à l'origine (null : pas chargées ou indisponibles)
let drawn = { vols: [], shadows: [] }, lastKey = '', lastGround = null, nextId = 1, note = '';

const HINT = {
  poly: 'Clique les sommets de l\'emprise sur le nuage ; double-clic ou « Terminer » pour fermer, Retour arrière retire le dernier sommet, Échap annule.',
  rect: 'Clique un coin du rectangle puis le coin opposé ; Échap annule.',
};
const noDepth = { depthCompare: 'always', depthWriteEnabled: false };
const fmtVol = (v) => `${Math.round(v).toLocaleString('fr-FR')} m³`;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
const info = (t) => { $('mv-info').textContent = t; };
export const massingDrawing = () => !!mode;

// Soleils pour lesquels on dessine l'ombre : réglages de « Soleil et ombres », sinon les deux solstices à midi solaire.
// L'axe y de la scène est le nord de la grille Lambert-93 : l'azimut (compté depuis le nord géographique) est corrigé de la convergence des méridiens.
function suns() {
  const s = state.store, how = $('mv-sun').value; note = '';
  if (!s || how === 'off') return [];
  const [lon, lat] = toWgs.forward([s.origin[0], s.origin[1]]), date = $('sun-date')?.value || '', okDate = /^\d{4}-\d\d-\d\d$/.test(date);
  const conv = gridConvergence(s.origin[0], s.origin[1], (c) => toWgs.forward(c), (c) => toWgs.inverse(c)), grid = (p) => ({ ...p, azimuth: p.azimuth + conv });
  if (how === 'set' && okDate) {
    const p = sunPosition(parisToUtc(date, +$('sun-hour').value), lat, lon);
    if (p.elevation > MIN_SUN) return [{ label: 'Ombre (date et heure de « Soleil et ombres »)', ...grid(p) }];
    note = 'Soleil trop bas à l\'heure réglée : ombres des solstices à midi solaire.';
  }
  const year = okDate ? +date.slice(0, 4) : new Date().getFullYear();
  return [[6, 'Ombre le 21 juin à midi solaire'], [12, 'Ombre le 21 décembre à midi solaire']].map(([m, label]) => ({ label, ...grid(solarNoon(year, m, 21, lat, lon)) }));
}
const sunKey = () => `${$('mv-sun').value}|${$('sun-date')?.value}|${$('sun-hour')?.value}`;

// Recalcule base, chiffres et ombres de chaque volume, puis le tableau (sans redessiner)
function compute() {
  const s = state.store, g = state.ground, list = s ? suns() : [];
  lastKey = sunKey(); lastGround = g;
  for (const v of vols) {
    const smp = g ? sampleGround(v.ring, (x, y) => groundZ(g, x, y)) : { min: Math.min(...v.zs), mean: v.zs.reduce((a, b) => a + b, 0) / v.zs.length };
    v.base = baseAltitude(smp, v.baseMode, v.baseAlt - (s ? s.origin[2] : 0));
    v.fig = massingFigures(v.ring, v.h, v.base);
    v.shadows = list.map((q) => { const sh = shadowRing(v.ring, v.h, q.azimuth, q.elevation); return sh && { ...sh, label: q.label, elevation: q.elevation, hit: nbrs ? shadedCount(sh.parts, v.ring, nbrs) : null }; }).filter(Boolean);
  }
  drawn = {
    vols: vols.map((v, i) => ({ polygon: v.ring.map((p) => [p[0], p[1], v.base]), h: v.h, fill: [...rgb(v.color), Math.round(v.opacity * 255)], line: i === sel ? [255, 255, 255, 255] : [255, 255, 255, 130] })),
    // emprise convexe : un seul anneau, avec son contour ; sinon des trapèzes jointifs, sans contour (il tracerait des traits à l'intérieur de l'ombre)
    shadows: vols.flatMap((v) => v.shadows.flatMap((sh) => sh.parts.map((q) => ({ polygon: q.map((p) => [p[0], p[1], v.base + 0.2]), w: sh.convex ? 1.5 : 0 })))),
  };
  table();
}
function update() { compute(); hooks.refresh(); }

function table() {
  const v = vols[sel], oz = state.store ? state.store.origin[2] : 0;
  $('mv-list').innerHTML = vols.length > 1 || (vols.length && !v) ? vols.map((q, i) => `<tr data-i="${i}"><td>${i === sel ? '<b>▸</b> ' : ''}n° ${q.id}</td><td>${fmtArea(q.fig.area)} × ${fmtM(q.h, 1)}</td><td><button class="btn" type="button" data-del="${i}" title="Supprimer ce volume">×</button></td></tr>`).join('') : '';
  $('mv-del').hidden = !v;
  if (!v) { $('mv-table').innerHTML = ''; if (!mode) info(''); return; } // plus de volume choisi : le message du volume supprimé ne reste pas
  const f = v.fig, rows = [
    ['Emprise', `${fmtArea(f.area)} · périmètre ${fmtLen(f.perimeter)}`], ['Volume', fmtVol(f.volume)],
    ['Base / faîtage', `${fmtM(f.base + oz, 1)} / ${fmtM(f.top + oz, 1)}`],
    ['Plancher indicatif', `${fmtArea(f.floorArea)} (${f.levels} ${f.levels > 1 ? 'niveaux' : 'niveau'} de 3 m)`],
    ...v.shadows.map((sh) => [sh.label, `${fmtLen(sh.length)} de long · ${fmtArea(sh.cast)} hors emprise · soleil à ${sh.elevation.toFixed(0)}°${sh.hit == null ? '' : ` · ${sh.hit} ${sh.hit > 1 ? 'bâtiments voisins touchés' : 'bâtiment voisin touché'}`}`]),
  ];
  $('mv-table').innerHTML = rows.map(([a, b]) => `<tr><td>${a}</td><td><b>${b}</b></td></tr>`).join('');
  if (!mode) info(f.crossed ? 'Le contour se croise : surface et volume ne sont pas fiables. Supprime ce volume et redessine l\'emprise.' : note);
}

// Recopie les réglages du volume choisi dans les champs
function syncInputs() {
  const v = vols[sel]; if (!v) return;
  $('mv-h').value = v.h; $('mv-hn').value = v.h; $('mv-base').value = v.baseMode; $('mv-alt-box').hidden = v.baseMode !== 'alt';
  $('mv-alt').value = Number.isFinite(v.baseAlt) ? v.baseAlt.toFixed(1) : ''; // vide : « Altitude saisie » partira de la base de ce volume, pas de celle d'un autre
  $('mv-color').value = v.color; $('mv-op').value = v.opacity;
}
// Applique un réglage au volume choisi
function apply(p) { const v = vols[sel]; if (!v) return; Object.assign(v, p); update(); }

function buttons() {
  $('mv-draw').textContent = mode === 'poly' ? 'Annuler le tracé' : 'Dessiner l\'emprise'; $('mv-draw').classList.toggle('active', mode === 'poly');
  $('mv-rect').textContent = mode === 'rect' ? 'Annuler le rectangle' : 'Rectangle'; $('mv-rect').classList.toggle('active', mode === 'rect');
  $('mv-done').hidden = !(mode === 'poly' && draft.length >= 3);
  $('viewer').style.cursor = mode ? 'crosshair' : '';
}
function stop(msg = '') { dropDraw('massing'); mode = null; draft = []; buttons(); info(msg); hooks.refresh(); }
function start(m) {
  if (mode === m) { stop(); return; }
  if (!state.shown) { info('Charge d\'abord un nuage de points.'); return; }
  takeDraw('massing', () => stop()); // un seul outil de tracé à la fois : arrête la mesure, le chemin ou le vol en cours de tracé
  mode = m; draft = []; buttons(); info(HINT[m]); hooks.refresh();
}

// Emprises des bâtiments voisins (BD TOPO, requête partagée avec « Tracés en 3D ») : sans elles, le décompte n'est pas affiché
async function loadNeighbours() {
  if (nbrs || !state.store) return;
  const token = state.loadToken, r = await ensureBuildings();
  if (token !== state.loadToken || !r || !state.store) return;
  const [ox, oy] = state.store.origin;
  nbrs = r.map((b) => b.ring.map((p) => [p[0] - ox, p[1] - oy]));
  if (vols.length) update();
}

function finish() {
  const pts = draft, vp = state.deck?.getViewports?.()[0];
  let ring = pts.map((p) => [p.x, p.y]);
  if (mode === 'rect' && pts.length === 2) ring = rectRing(ring[0], ring[1], $('mv-align').value === 'view' && vp ? viewAngle(vp.viewProjectionMatrix) : 0);
  ring = normalizeRing(ring);
  if (ring.length < 3 || !(massingFigures(ring, 1).area > 0.01)) { stop('Emprise trop petite : recommence le tracé.'); return; }
  const alt = parseFloat($('mv-alt').value);
  vols.push({ id: nextId++, ring, zs: pts.map((p) => p.z), h: +$('mv-hn').value || 6, baseMode: $('mv-base').value, baseAlt: alt, color: $('mv-color').value, opacity: +$('mv-op').value });
  sel = vols.length - 1; dropDraw('massing'); mode = null; draft = []; buttons(); info('');
  update(); loadNeighbours();
}

function remove(i) {
  vols.splice(i, 1); sel = Math.min(sel >= i && sel > 0 ? sel - 1 : sel, vols.length - 1);
  syncInputs(); update();
}

function layers(k) {
  if (!vols.length && !draft.length) return [];
  if (vols.length && (sunKey() !== lastKey || state.ground !== lastGround)) compute(); // l'heure du soleil ou le sol ont changé depuis le dernier calcul
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], out = [];
  if (drawn.shadows.length) out.push(new PolygonLayer({ id: 'massing-shadow', data: drawn.shadows, getPolygon: (d) => d.polygon, filled: true, stroked: true, extruded: false, getFillColor: [15, 20, 45, 110], getLineColor: [15, 20, 45, 220], lineWidthUnits: 'pixels', getLineWidth: (d) => d.w, modelMatrix: m, parameters: noDepth }));
  if (drawn.vols.length) out.push(new PolygonLayer({ id: 'massing', data: drawn.vols, getPolygon: (d) => d.polygon, getElevation: (d) => d.h, extruded: true, wireframe: true, getFillColor: (d) => d.fill, getLineColor: (d) => d.line, lineWidthMinPixels: 1, modelMatrix: m, material: { ambient: 0.7, diffuse: 0.5, shininess: 8 } }));
  if (draft.length) {
    const pos = (p) => [p.x, p.y, p.z + 0.3], path = draft.map(pos); if (draft.length > 2) path.push(path[0]);
    if (draft.length > 1) out.push(new PathLayer({ id: 'massing-draft', data: [{ path }], getPath: (d) => d.path, getColor: [255, 159, 67], getWidth: 3, widthUnits: 'pixels', modelMatrix: m, parameters: noDepth }));
    out.push(new ScatterplotLayer({ id: 'massing-draft-pts', data: draft, getPosition: pos, getFillColor: [255, 159, 67], getLineColor: [255, 255, 255], stroked: true, lineWidthUnits: 'pixels', getLineWidth: 2, radiusUnits: 'pixels', getRadius: 5, modelMatrix: m, parameters: noDepth }));
  }
  return out;
}

export function resetMassing() {
  dropDraw('massing'); vols = []; sel = -1; mode = null; draft = []; nbrs = null; drawn = { vols: [], shadows: [] }; lastKey = ''; lastGround = null; note = '';
  if ($('mv-draw')) {
    buttons(); info(''); $('mv-list').innerHTML = ''; $('mv-table').innerHTML = ''; $('mv-del').hidden = true;
    $('mv-base').value = 'low'; $('mv-alt').value = ''; $('mv-alt-box').hidden = true; // l'altitude saisie pour une scène ne vaut pas pour la suivante
  }
}

export function initMassing() {
  hooks.layerProviders.push(layers);
  $('mv-draw').onclick = () => start('poly'); $('mv-rect').onclick = () => start('rect');
  $('mv-done').onclick = () => { if (mode === 'poly' && draft.length >= 3) finish(); };
  $('mv-clear').onclick = () => { resetMassing(); hooks.refresh(); };
  $('mv-del').onclick = () => { if (vols[sel]) remove(sel); };
  $('mv-list').onclick = (e) => {
    const del = e.target.closest('[data-del]'), row = e.target.closest('tr[data-i]');
    if (del) remove(+del.dataset.del); else if (row) { sel = +row.dataset.i; syncInputs(); update(); }
  };
  const height = (v) => { const h = Math.max(0.5, Math.min(300, +v || 0)); $('mv-h').value = h; $('mv-hn').value = h; apply({ h }); };
  $('mv-h').oninput = () => height($('mv-h').value); $('mv-hn').onchange = () => height($('mv-hn').value);
  $('mv-base').onchange = () => {
    const alt = $('mv-base').value === 'alt', v = vols[sel]; $('mv-alt-box').hidden = !alt;
    if (alt && $('mv-alt').value === '' && v && state.store) $('mv-alt').value = (v.base + state.store.origin[2]).toFixed(1); // part de la base actuelle
    apply({ baseMode: $('mv-base').value, baseAlt: parseFloat($('mv-alt').value) });
  };
  $('mv-alt').oninput = () => apply({ baseAlt: parseFloat($('mv-alt').value) });
  $('mv-color').oninput = () => apply({ color: $('mv-color').value }); $('mv-op').oninput = () => apply({ opacity: +$('mv-op').value });
  $('mv-sun').onchange = () => vols.length && update();
  for (const id of ['sun-date', 'sun-hour']) $(id)?.addEventListener('input', () => vols.length && update()); // suit les réglages « Soleil et ombres »

  const v = $('viewer'), tap = tapGuard(v);
  v.addEventListener('click', (e) => {
    if (!tap(e) || !mode) return; // un glissement (rotation de la vue) n'ajoute pas de sommet
    e.stopImmediatePropagation(); e.preventDefault();
    if (e.detail >= 2) return; // second clic d'un double-clic : dblclick ferme le polygone
    const p = pickPoint(e.clientX, e.clientY); if (!p) { info('Aucun point sous le curseur : clique plus près du nuage.'); return; }
    const q = draft[draft.length - 1];
    if (q && Math.hypot(p.x - q.x, p.y - q.y) < 0.05) return; // garde-fou : même point que le sommet précédent
    draft.push({ x: p.x, y: p.y, z: p.z });
    if (mode === 'rect' && draft.length === 2) { finish(); return; }
    buttons(); info(HINT[mode]); hooks.refresh();
  }, true);
  v.addEventListener('dblclick', (e) => {
    if (!mode) return;
    e.stopImmediatePropagation(); // ne recentre pas la caméra pendant le tracé
    if (mode === 'poly' && draft.length >= 3) finish();
  }, true);
  window.addEventListener('keydown', (e) => {
    if (!mode || e.target.matches?.('input, select, textarea')) return;
    if (e.key === 'Backspace') { draft.pop(); buttons(); hooks.refresh(); e.preventDefault(); }
    else if (e.key === 'Escape') stop('Tracé annulé.');
    else if (e.key === 'Enter' && mode === 'poly' && draft.length >= 3) finish();
  });
  buttons();
}
