// Interface : bascule carte ⇄ 3D, panneau des classes, liste des dalles, thème.
import { $, classInfo, esc } from './util.js';
import { state, hooks } from './state.js';
import { stopSession } from './loader.js';
import { ensureDeck, releasePoints } from './render.js';
import { map, refreshTiles } from './map.js';
import { buildGround } from './ground.js';
import { updateCutRange, updateAltRange } from './cut.js';
import { loadVectors, rebuildVectors, resetVectors } from './vectors.js';
import { resetMeasure } from './measure.js';
import { resetAnalyses } from './analyses.js';
import { resetCutPlane } from './cutplane.js';
import { resetFlight } from './flight.js';
import { resetWalk } from './walk.js';
import { resetTrail } from './trail.js';
import { resetTrees } from './trees.js';
import { resetRoofs } from './roofs.js';
import { resetPools } from './pools.js';
import { resetTerrainX } from './terrainxui.js';
import { resetLandscape } from './landscapeui.js';
import { resetOpenData } from './opendata.js';
import { resetBuildable } from './buildui.js';
import { resetZoneCompare } from './zonecompare.js';
import { resetVTour } from './vtour.js';
import { resetStereo } from './stereo.js';
import { resetScanUi } from './scanui.js';
import { resetCinema } from './cinema.js';
import { resetLasso } from './lasso.js';
import { resetPeaks } from './peaks.js';
import { resetToponyms } from './toponyms.js';
import { resetMassing } from './massing.js';
import { resetEarthwork } from './earthwork.js';
import { resetWeather } from './weather.js';
import { resetTerrainViz } from './terrainviz.js';
import { showNavPad3D } from './navpad3d.js';
import { bareTerrain } from './terrain.js';
import { clearBuilding } from './interact3d.js';
import { resetTour } from './tour.js';
import { showMiniMap } from './minimap.js';
import { applyPendingScene } from './scenes.js';
import { resetIsolated } from './outliers.js';
import { updateShadows, resetShadows } from './shadows.js';
import { resetOrtho } from './ortho.js';
import { setCompare } from './compare.js';
import { isPresenting, setPresent } from './present.js';
import { showWelcome } from './welcome.js';

// Éléments qui n'ont de sens que sur la carte 2D
const MAP_UI = ['search', 'btn-save', 'btn-png', 'btn-pdf', 'btn-print', 'btn-mapreset', 'places', 'maplayers'];
const setPanelHidden = (h) => document.body.classList.toggle('panel-hidden', h);
const setMapUi = (on) => { for (const id of MAP_UI) $(id).hidden = !on; showNavPad3D(!on); };

// Remet à zéro tous les outils de la vue 3D (résultats, calques, animations, grilles en cache)
function resetTools() {
  resetVectors();
  resetShadows();
  resetOrtho();
  resetMeasure();
  resetAnalyses();
  resetCutPlane();
  resetFlight();
  resetToponyms(); resetMassing(); resetEarthwork();
  resetWalk(); resetTrail(); resetTrees(); resetRoofs(); resetPools(); resetTerrainX(); resetLandscape(); resetScanUi(); resetCinema(); resetOpenData(); resetBuildable(); resetZoneCompare(); resetVTour(); resetStereo(); resetLasso(); resetPeaks(); resetWeather();
  resetTerrainViz();
  clearBuilding();
  resetTour();
}

export function showViewer() {
  showWelcome(false); // l'aide d'accueil n'a plus lieu d'être une fois une dalle ouverte
  resetTools();
  setMapUi(false); $('coords').hidden = true; $('tileinfo').hidden = true;
  $('map').hidden = true; $('viewer').hidden = false; $('panel').hidden = false; $('btn-map').hidden = false; showMiniMap(true); $('btn-panel').hidden = false; $('btn-shot').hidden = false; $('btn-card').hidden = false; $('btn-quarter').hidden = false; $('btn-tilecard').hidden = false; $('btn-present').hidden = false; $('btn-scan').hidden = false; $('btn-film').hidden = false; $('btn-share').hidden = false; $('btn-report').hidden = false; setPanelHidden(innerWidth < 800); // petit écran : panneau replié au départ
  state.fitted = false; state.store = null; state.shown = null; state.ground = null;
  state.hidden.clear(); $('classes').innerHTML = ''; classN = -1;
  $('cut-on').checked = false; $('cut-offset').value = 0;
  ensureDeck();
}

function backToMap() {
  stopSession(); resetIsolated();
  $('compare-on').checked = false; setCompare(false);
  showMiniMap(false); $('btn-panel').hidden = true; $('btn-shot').hidden = true; $('btn-card').hidden = true; $('btn-quarter').hidden = true; $('btn-tilecard').hidden = true; $('btn-present').hidden = true; $('btn-scan').hidden = true; $('btn-film').hidden = true; $('btn-share').hidden = true; $('btn-report').hidden = true; if (isPresenting()) setPresent(false); setPanelHidden(false);
  $('viewer').hidden = true; $('panel').hidden = true; $('btn-map').hidden = true; $('map').hidden = false; setMapUi(true);
  // Libère le nuage : la 3D ne se rouvre que par openTiles → showViewer, qui repart de zéro (la dernière scène reste dans localStorage).
  resetTools(); // arrête les animations et vide les grilles en cache (modèle de surface, ombres, paysage, etc.)
  state.store = null; state.shown = null; state.ground = null; state.dsm = null;
  releasePoints(); state.deck?.setProps({ layers: [] }); // rend les tampons de points et les tampons GPU
  map.resize(); refreshTiles();
}

// La vue 3D est complète : sol, tracés, classes
function onSettle(first) {
  updateCutRange();
  updateAltRange(first);
  state.ground = buildGround(state.store);
  state.dsm = null; // le modèle de surface mis en cache (mesures, constructibilité) date du nuage précédent
  if ($('shadow-on').checked) updateShadows(true); // le nuage a changé : DSM et ombres à refaire
  if (first) applyPendingScene(); // scène enregistrée : filtres, classes masquées, visite et caméra
  if (first) loadVectors(); else { rebuildVectors(); hooks.refresh(); }
  if (state.store.n !== classN) { classN = state.store.n; buildClassPanel(); } // inutile de recompter si aucun point n'est arrivé
  if (['agl', 'slope'].includes($('color').value)) hooks.render(); // couleurs qui dépendent du sol
}

let classCounts = {}, classN = -1;
function buildClassPanel() {
  const st = state.store, counts = {};
  for (let i = 0; i < st.n; i++) counts[st.cls[i]] = (counts[st.cls[i]] || 0) + 1;
  classCounts = counts;
  renderClasses();
}
// Chaque ligne : case à cocher (afficher / masquer) ; un clic sur la pastille de couleur isole la classe (re-clic : tout réafficher)
function renderClasses() {
  $('classes').innerHTML = '';
  const all = Object.keys(classCounts).map(Number).sort((a, b) => a - b);
  for (const c of all) {
    const [name, rgb] = classInfo(c);
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" ${state.hidden.has(c) ? '' : 'checked'}><i style="background:rgb(${rgb})" title="Isoler cette classe"></i>${name}<small>${(classCounts[c] / 1000).toFixed(0)} k</small>`;
    l.querySelector('input').onchange = (e) => { e.target.checked ? state.hidden.delete(c) : state.hidden.add(c); hooks.render(); };
    l.querySelector('i').onclick = (e) => {
      e.preventDefault();
      const isolated = all.every((x) => (x === c) === !state.hidden.has(x));
      state.hidden.clear();
      if (!isolated) for (const x of all) if (x !== c) state.hidden.add(x);
      renderClasses(); hooks.render();
    };
    $('classes').append(l);
  }
}

// ---------- Liste des dalles (sélection multiple) ----------
const TILE_LABEL = {
  queued: ['wait', 'en attente'], opening: ['wait', 'ouverture…'], retry: ['warn', 'nouvel essai'], failed: ['fail', 'indisponible'],
};
let tileListQueued = false;
function renderTileList() {
  tileListQueued = false;
  const S = state.session;
  const card = $('tiles-card');
  card.hidden = !S || S.tiles.size < 2;
  if (card.hidden) return;
  $('tilelist').innerHTML = [...S.tiles.values()].map((t) => {
    const [cls, txt] = TILE_LABEL[t.state] || ['ok', `${t.state === 'cache' ? 'cache · ' : ''}${(t.points / 1e6).toFixed(1)} M pts`];
    return `<div class="trow"><span class="dot ${cls}"></span><span>${esc(t.id)}</span><small>${esc(txt)}</small></div>`;
  }).join('');
}
const scheduleTileList = () => { if (!tileListQueued) { tileListQueued = true; requestAnimationFrame(renderTileList); } };

// ---------- Thème clair / sombre ----------
// Thèmes sombres : le bouton de l'en-tête propose alors le clair, et inversement
export const DARK_THEMES = ['dark', 'ocean', 'forest', 'twilight', 'ember'];
export const THEMES = [...DARK_THEMES, 'light', 'paper', 'mint'];
export function applyTheme(t) {
  if (!THEMES.includes(t)) t = 'dark';
  document.documentElement.dataset.theme = t;
  localStorage.setItem('theme', t);
  $('theme-ico').setAttribute('href', DARK_THEMES.includes(t) ? '#i-sun' : '#i-moon'); const sel = $('pref-theme'); if (sel) sel.value = t; // le soleil propose de passer en clair
}

// Les listes étroites coupent les libellés longs : le texte complet reste lisible au survol
const optionTitles = () => document.querySelectorAll('#panel select').forEach((s) => { const f = () => (s.title = s.title || s.selectedOptions[0]?.textContent || ''); s.addEventListener('change', () => { s.title = s.selectedOptions[0]?.textContent || ''; }); f(); });

export function initPanel() {
  optionTitles();
  hooks.showViewer = showViewer;
  hooks.onSettle = onSettle;
  hooks.classesChanged = renderClasses;
  $('bare-terrain').onclick = bareTerrain;
  $('cls-all').onclick = () => { state.hidden.clear(); renderClasses(); hooks.render(); };
  hooks.tilesChanged = scheduleTileList; // (la mini-carte s'y ajoute dans initMiniMap)
  $('btn-map').onclick = backToMap;
  $('btn-panel').onclick = () => setPanelHidden(!document.body.classList.contains('panel-hidden'));
  applyTheme(document.documentElement.dataset.theme);
  $('btn-theme').onclick = () => applyTheme(DARK_THEMES.includes(document.documentElement.dataset.theme) ? 'light' : 'dark');
}
