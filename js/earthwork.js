// Déblai / remblai d'une plateforme : on trace l'emprise sur le sol (polygone ou rectangle), on choisit l'altitude cible,
// et les volumes de terre à enlever ou à apporter sont calculés sur la grille du sol (earthworkcore.js).
import { PathLayer, ScatterplotLayer, SolidPolygonLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { groundZ } from './ground.js';
import { fmtM, fmtArea } from './units.js';
import { pickPoint, tapGuard } from './measure.js';
import { footprint, earthwork, balanceAltitude, balanceGap, rectRing, SWELL } from './earthworkcore.js';
import { takeDraw, dropDraw } from './drawlock.js';

let mode = null; // tracé en cours : 'poly' | 'rect'
let endedAt = -1e9; // instant où un clic a terminé le tracé : le double-clic qui suit ne doit ni recentrer la vue ni sélectionner un bâtiment
const justEnded = () => performance.now() - endedAt < 600;
export const earthworkDrawing = () => !!mode || justEnded();
let pts = []; // sommets cliqués { x, y }
let ring = null; // emprise fermée [[x, y]…]
let fp = null, fpFor = null; // emprise sur la grille, et la grille dont elle vient
let target = NaN; // altitude cible relative (comme la grille)
let res = null; // dernier résultat de earthwork()

const CUT = [240, 96, 40], FILL = [50, 120, 240], EDGE = [255, 214, 90];
const fmtVol = (v) => Math.round(v).toLocaleString('fr-FR') + ' m³';
const swell = () => { const v = parseFloat($('ew-swell').value); return v >= 1 && v <= 2 ? v : SWELL; };
const opts = () => ({ swell: swell(), slope: $('ew-talus').checked ? +$('ew-slope').value : 0 });

function syncUi() {
  $('ew-poly').textContent = mode === 'poly' ? '■ Annuler le tracé' : '✎ Tracer l\'emprise';
  $('ew-rect').classList.toggle('active', mode === 'rect');
  $('ew-close').hidden = !(mode === 'poly' && pts.length >= 3);
  $('ew-box').hidden = !fp || !fp.area;
  $('ew-slope-row').hidden = !$('ew-talus').checked;
  if (mode) $('viewer').style.cursor = 'crosshair'; // sinon on laisse le curseur des autres outils (remis à zéro dans stopDrawing)
}

function stopDrawing() { if (mode) { $('viewer').style.cursor = ''; dropDraw('earthwork'); } mode = null; pts = []; }

// (Re)calcule l'emprise sur la grille du sol courante ; faux si elle ne recouvre aucun sol
function ensureFootprint() {
  const g = state.ground;
  if (!ring || !g) return false;
  if (fpFor !== g) { fp = footprint(g, ring, 8); fpFor = g; } // 8 × 8 échantillons par cellule de 4 m : un tous les 50 cm
  return fp.area > 0;
}

function setTarget(z, redraw = true) {
  target = Math.max(fp.zMin, Math.min(fp.zMax, z));
  const oz = state.store.origin[2], sl = $('ew-slider');
  sl.min = (fp.zMin + oz).toFixed(2); sl.max = (fp.zMax + oz).toFixed(2); sl.value = (target + oz).toFixed(2);
  $('ew-alt').value = (target + oz).toFixed(2);
  compute(redraw);
}

function compute(redraw = true) {
  if (!state.store || !ensureFootprint()) { res = null; $('ew-table').innerHTML = ''; $('ew-note').textContent = ''; syncUi(); if (redraw) hooks.refresh(); return; }
  if (!Number.isFinite(target)) target = fp.zMean;
  res = earthwork(state.ground, fp, target, opts());
  const oz = state.store.origin[2], t = res.talus, b = res.balance, even = Math.abs(b) < 0.5;
  const rows = [
    ['Surface de la plateforme', fmtArea(res.area)], ['Altitude cible', fmtM(target + oz, 2)],
    ['Sol sous l\'emprise (min / moyen / max)', `${fmtM(fp.zMin + oz, 1)} / ${fmtM(fp.zMean + oz, 1)} / ${fmtM(fp.zMax + oz, 1)}`],
    ['Déblai (en place)', fmtVol(res.cut)], ['Remblai', fmtVol(res.fill)],
    ['Surface en déblai / en remblai', `${fmtArea(res.cutArea)} / ${fmtArea(res.fillArea)}`],
    ['Hauteur max de déblai / de remblai', `${fmtM(res.maxCut, 2)} / ${fmtM(res.maxFill, 2)}`],
    ['Déblai foisonné', `${fmtVol(res.loose)} (× ${res.swell.toFixed(2).replace('.', ',')})`],
    [even ? 'Bilan : équilibré' : b > 0 ? 'Bilan : excédent à évacuer' : 'Bilan : apport nécessaire', even ? '≈ 0 m³' : fmtVol(Math.abs(b))],
    ['Camions (≈ 10 m³ foisonnés chacun, ordre de grandeur)', even ? '0' : `≈ ${res.trucks.toLocaleString('fr-FR')}`],
  ];
  if (t) rows.push(['Dont talus : déblai / remblai', `${fmtVol(t.cut)} / ${fmtVol(t.fill)}`], ['Emprise des talus', fmtArea(t.area)]);
  if (res.missing) rows.push(['Emprise sans donnée de sol', `${(res.noData * 100).toFixed(1).replace('.', ',')} %`]);
  $('ew-table').innerHTML = rows.map(([a, v]) => `<tr><td>${a}</td><td>${v}</td></tr>`).join('');
  $('ew-info').textContent = `Plateforme : ${fmtArea(res.area)} · cible ${fmtM(target + oz, 2)} · déblai ${fmtVol(res.cut)} · remblai ${fmtVol(res.fill)}`;
  $('ew-leg-cut').textContent = fmtM(res.maxCut, 1); $('ew-leg-fill').textContent = fmtM(res.maxFill, 1);
  $('ew-note').textContent = !t ? '' : t.truncated ? 'Les talus sortent de la zone chargée : leur volume est sous-estimé.' : t.missing ? 'Les talus touchent des cellules sans sol : leur volume est sous-estimé.' : '';
  syncUi();
  if (redraw) hooks.refresh();
}

// Ferme l'emprise et lance le premier calcul (cible = sol moyen)
function finish(r) {
  stopDrawing(); ring = r; fp = null; fpFor = null; res = null; target = NaN;
  if (!state.ground) { ring = null; $('ew-info').textContent = 'Le sol n\'est pas encore estimé : attends la fin du chargement.'; syncUi(); hooks.refresh(); return; }
  if (!ensureFootprint()) { ring = null; $('ew-info').textContent = 'Aucun sol connu sous cette emprise : trace-la sur le terrain.'; syncUi(); hooks.refresh(); return; }
  setTarget(fp.zMean);
}

function start(m) {
  if (mode === m) { stopDrawing(); $('ew-info').textContent = ''; syncUi(); hooks.refresh(); return; }
  if (!state.store) return;
  takeDraw('earthwork', () => { if (!mode) return; stopDrawing(); $('ew-info').textContent = ''; syncUi(); hooks.refresh(); }); // un seul outil de tracé à la fois : arrête mesure, chemin, vol…
  ring = null; fp = null; fpFor = null; res = null; target = NaN; pts = []; mode = m;
  $('ew-table').innerHTML = ''; $('ew-note').textContent = '';
  $('ew-info').textContent = m === 'rect' ? 'Clique deux coins opposés du rectangle sur le sol.' : 'Clique les sommets de l\'emprise sur le sol ; double-clic pour fermer, Retour arrière retire le dernier, Échap annule.';
  syncUi(); hooks.refresh();
}

function layers(k) {
  if (ring && state.ground && fpFor !== state.ground && state.store) { // le sol a été recalculé (nuage complété) : emprise, bornes de la cible et résultats à jour
    if (ensureFootprint() && Number.isFinite(target)) setTarget(target, false); else { compute(false); $('ew-info').textContent = ''; }
  }
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], g = state.ground, top = { depthCompare: 'always', depthWriteEnabled: false }, out = [];
  if (res && ring) {
    const hi = Math.max(res.maxCut, res.maxFill, 0.5), cell = g ? g.cell : 4, plane = ring.map(([x, y]) => [x, y, target]);
    const col = (c) => [...(c.d >= 0 ? CUT : FILL), Math.abs(c.d) < 0.02 ? 0 : Math.round(60 + 180 * Math.min(1, Math.abs(c.d) / hi))];
    if ($('ew-show').checked) out.push(new ScatterplotLayer({ id: 'ew-cells', data: res.data, getPosition: (c) => [c.x, c.y, c.z + 0.2], getFillColor: col, radiusUnits: 'meters', getRadius: (c) => cell * 0.56 * Math.sqrt(Math.min(1, c.w)), modelMatrix: m, parameters: top }));
    out.push(
      new SolidPolygonLayer({ id: 'ew-plane', data: [{ polygon: plane }], getPolygon: (d) => d.polygon, getFillColor: [...EDGE, 46], modelMatrix: m, parameters: { depthCompare: 'less-equal', depthWriteEnabled: false } }), // le terrain plus haut que la cible masque le plan
      new PathLayer({ id: 'ew-edge', data: [{ path: [...plane, plane[0]] }], getPath: (d) => d.path, getColor: EDGE, getWidth: 2.5, widthUnits: 'pixels', modelMatrix: m, parameters: top }),
    );
  }
  if (mode && pts.length) {
    const z = (p) => (g ? groundZ(g, p.x, p.y) : 0) + 1, line = pts.map((p) => [p.x, p.y, z(p)]);
    if (pts.length > 2) line.push(line[0]);
    if (pts.length > 1) out.push(new PathLayer({ id: 'ew-draw-path', data: [{ path: line }], getPath: (d) => d.path, getColor: EDGE, getWidth: 2.5, widthUnits: 'pixels', modelMatrix: m, parameters: top }));
    out.push(new ScatterplotLayer({ id: 'ew-draw-pts', data: [...pts], getPosition: (p) => [p.x, p.y, z(p)], getFillColor: EDGE, getLineColor: [255, 255, 255], stroked: true, lineWidthUnits: 'pixels', getLineWidth: 2, radiusUnits: 'pixels', getRadius: 5, modelMatrix: m, parameters: top }));
  }
  return out;
}

function closePoly() { if (mode === 'poly' && pts.length >= 3) finish(pts.map((p) => [p.x, p.y])); }

export function resetEarthwork() {
  stopDrawing(); ring = null; fp = null; fpFor = null; res = null; target = NaN;
  if ($('ew-info')) { $('ew-info').textContent = ''; $('ew-note').textContent = ''; $('ew-table').innerHTML = ''; $('ew-alt').value = ''; syncUi(); }
}

export function initEarthwork() {
  hooks.layerProviders.push(layers);
  $('ew-poly').onclick = () => start('poly');
  $('ew-rect').onclick = () => start('rect');
  $('ew-close').onclick = closePoly;
  $('ew-clear').onclick = () => { resetEarthwork(); hooks.refresh(); };
  $('ew-alt').onchange = () => { const v = parseFloat($('ew-alt').value); if (fp?.area && state.store && Number.isFinite(v)) setTarget(v - state.store.origin[2]); };
  $('ew-slider').oninput = () => { if (fp?.area && state.store) setTarget(+$('ew-slider').value - state.store.origin[2]); };
  const preset = (id, z) => { $(id).onclick = () => { if (state.store && ensureFootprint()) setTarget(z()); }; };
  preset('ew-mean', () => fp.zMean); preset('ew-low', () => fp.zMin); preset('ew-high', () => fp.zMax);
  $('ew-balance').onclick = () => {
    if (!state.store || !ensureFootprint()) return;
    setTarget(balanceAltitude(state.ground, fp, opts()));
    if (!balanceGap(state.ground, fp, opts())) return;
    // avec des talus le bilan ne change pas toujours de signe entre le point bas et le point haut : on le dit (nœud de texte séparé, traduit à part)
    const n = $('ew-note'), msg = 'Pas d\'équilibre possible entre le point bas et le point haut avec ces talus : essaie une autre pente de talus ou sans talus.';
    if (n.textContent) n.append(document.createTextNode(' ' + msg)); else n.textContent = msg;
  };
  for (const id of ['ew-swell', 'ew-talus', 'ew-slope', 'ew-show']) $(id).onchange = () => { if (ring) compute(); else syncUi(); };
  const tap = tapGuard($('viewer'));
  $('viewer').addEventListener('click', (e) => {
    if (!tap(e) || !mode) return; // un glissement (rotation de la vue) ne pose pas de sommet
    e.stopImmediatePropagation(); e.preventDefault();
    if (mode === 'poly' && e.detail >= 2 && pts.length >= 3) { endedAt = performance.now(); closePoly(); return; } // second clic d'un double-clic : ferme sans ajouter de sommet
    const p = pickPoint(e.clientX, e.clientY); if (!p) return;
    pts.push({ x: p.x, y: p.y });
    if (mode === 'rect' && pts.length === 2) {
      if (Math.abs(pts[1].x - pts[0].x) < 0.5 || Math.abs(pts[1].y - pts[0].y) < 0.5) { pts.pop(); $('ew-info').textContent = 'Rectangle trop étroit : clique un coin opposé plus éloigné.'; return; }
      endedAt = performance.now(); finish(rectRing(pts[0], pts[1])); return;
    }
    $('ew-info').textContent = mode === 'rect' ? 'Clique le coin opposé.' : pts.length < 3 ? 'Ajoute au moins trois sommets.' : `${pts.length} sommets · double-clic ou « Fermer le polygone » pour terminer`;
    syncUi(); hooks.refresh();
  }, true);
  $('viewer').addEventListener('dblclick', (e) => { if (mode || justEnded()) e.stopImmediatePropagation(); }, true); // pas de recentrage ni de sélection pendant le tracé, ni au double-clic qui le termine
  window.addEventListener('keydown', (e) => {
    if (!mode || e.target.matches?.('input, select, textarea')) return;
    if (e.key === 'Backspace') { if (pts.length) { pts.pop(); $('ew-info').textContent = pts.length ? `${pts.length} sommets · double-clic ou « Fermer le polygone » pour terminer` : ''; syncUi(); hooks.refresh(); } e.preventDefault(); }
    else if (e.key === 'Enter') closePoly();
    else if (e.key === 'Escape') { stopDrawing(); $('ew-info').textContent = 'Tracé annulé.'; syncUi(); hooks.refresh(); }
  });
  syncUi();
}
