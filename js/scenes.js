// Scènes 3D : enregistre les dalles chargées, la caméra, les réglages et les filtres pour rouvrir la scène en un clic.
import { $, status } from './util.js';
import { state } from './state.js';
import { getView, goToView } from './render.js';
import { openTiles } from './loader.js';
import { setControl } from './settings.js';
import { tourStops, loadTour } from './tour.js';
import { getTrail, setTrail } from './trail.js';
import { getFlightPath, setFlightPath } from './flight.js';
import { getMeasure, setMeasure } from './measure.js';
import { loadScenes, saveScenes, addScene, removeScene, renameScene } from './scenesData.js';

const SETTING_IDS = ['color', 'size-auto', 'size', 'edl-on', 'edl-strength', 'fog', 'zscale', 'detail', 'budget', 'osm-roads', 'osm-water', 'osm-rail', 'contours-on', 'contour-step'];
let scenes = loadScenes(localStorage);
let pending = null; // scène en cours de chargement : appliquée quand la vue 3D est complète

const persist = () => { if (!saveScenes(localStorage, scenes)) status('Impossible de sauvegarder (stockage du navigateur plein ou désactivé).'); };
const fmtDate = (t) => new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });

// Tracés et mesures de la scène, en Lambert-93 absolu (l'origine locale change d'une ouverture à l'autre)
function captureExtras() {
  const [ox, oy, oz] = state.store.origin, abs = (p) => ({ x: p.x + ox, y: p.y + oy, ...(p.z != null ? { z: p.z + oz } : {}) });
  const ex = {}, tr = getTrail(), fl = getFlightPath(), me = getMeasure();
  if (tr.length) ex.trail = tr.map(abs);
  if (fl.length) ex.flight = fl.map(abs);
  if (me) ex.measure = { tool: me.tool, closed: me.closed, pts: me.pts.map(abs) };
  return Object.keys(ex).length ? ex : null;
}
function applyExtras(ex) {
  if (!ex || !state.store) return;
  const [ox, oy, oz] = state.store.origin, rel = (p) => ({ x: p.x - ox, y: p.y - oy, ...(p.z != null ? { z: p.z - oz } : {}) });
  if (ex.trail) setTrail(ex.trail.map(rel));
  if (ex.flight) setFlightPath(ex.flight.map(rel));
  if (ex.measure) setMeasure({ ...ex.measure, pts: ex.measure.pts.map(rel) });
}

export function capture(name) {
  const S = state.session, s = state.store;
  const alt = { lo: +$('alt-min').value, hi: +$('alt-max').value, on: +$('alt-min').value > +$('alt-min').min || +$('alt-max').value < +$('alt-max').max };
  return {
    id: Date.now(), date: Date.now(), name,
    tiles: [...S.tiles.values()].map((t) => ({ id: t.id, source: t.source, bbox: t.bbox })),
    view: getView(), oz: s.origin[2],
    settings: Object.fromEntries(SETTING_IDS.map((id) => [id, $(id).type === 'checkbox' ? $(id).checked : $(id).value])),
    hidden: [...state.hidden], alt: alt.on ? [alt.lo, alt.hi] : null, tour: tourStops(), extras: captureExtras(),
  };
}

export function saveCurrentScene() {
  if (!state.session || !state.store) { status('Charge d\'abord une dalle.'); return; }
  const name = $('scene-name').value.trim() || `Scène ${state.session.tiles.size > 1 ? state.session.tiles.size + ' dalles' : [...state.session.tiles.keys()][0]}`;
  scenes = addScene(scenes, capture(name));
  persist(); render(); $('scene-name').value = '';
  status(`Scène enregistrée : ${name}`);
}

export function openScene(sc) {
  pending = sc;
  for (const [id, v] of Object.entries(sc.settings || {})) if (id !== 'budget' && SETTING_IDS.includes(id)) setControl(id, v); // le budget est réappliqué après l'ouverture (qui l'adapte au nombre de dalles)
  openTiles(sc.tiles, sc.name);
  if (sc.settings?.budget && SETTING_IDS.includes('budget')) setControl('budget', sc.settings.budget);
}

// Appelée quand la scène est complète (première fois) : filtres, classes masquées, visite, caméra
export function applyPendingScene() {
  const sc = pending;
  if (!sc || !state.store) return false;
  pending = null;
  // une autre dalle a été ouverte entre-temps : on n'applique pas la vue d'une scène à une autre
  const ids = state.session ? [...state.session.tiles.keys()] : [];
  if (sc.tiles.length !== ids.length || !sc.tiles.every((t) => ids.includes(t.id))) return false;
  state.hidden.clear(); for (const c of sc.hidden || []) state.hidden.add(c);
  if (sc.alt) { $('alt-min').value = sc.alt[0]; $('alt-max').value = sc.alt[1]; $('alt-min').dispatchEvent(new Event('input')); }
  loadTour(sc.tour);
  const v = JSON.parse(JSON.stringify(sc.view)), k = +$('zscale').value;
  if (v.target) v.target[2] += (sc.oz - state.store.origin[2]) * k; // l'origine verticale dépend de l'ordre d'ouverture des dalles
  goToView(v, 0);
  applyExtras(sc.extras);
  return true;
}

function render() {
  for (const box of document.querySelectorAll('.scene-list')) {
    box.replaceChildren(...(scenes.length ? scenes.map((sc) => {
      const row = document.createElement('div');
      row.className = 'place';
      const go = document.createElement('button');
      go.type = 'button'; go.className = 'place-main'; go.title = 'Rouvrir cette scène';
      const name = document.createElement('span'); name.className = 'place-name'; name.textContent = sc.name;
      const meta = document.createElement('small'); meta.textContent = `${fmtDate(sc.date)} · ${sc.tiles.length} dalle${sc.tiles.length > 1 ? 's' : ''}`;
      go.append(name, meta); go.onclick = () => openScene(sc);
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'place-act'; del.title = 'Supprimer'; del.textContent = '✕';
      del.onclick = () => { scenes = removeScene(scenes, sc.id); persist(); render(); };
      row.append(go, del);
      return row;
    }) : [Object.assign(document.createElement('div'), { className: 'empty-note', textContent: 'Aucune scène enregistrée.' })]));
  }
  $('scenes-count').textContent = scenes.length ? `(${scenes.length})` : '';
}

export function initScenes() {
  $('scene-save').onclick = saveCurrentScene;
  $('scene-name').onkeydown = (e) => { if (e.key === 'Enter') saveCurrentScene(); };
  render();
}

// ---------- Reprise de la dernière scène ----------
const LAST_KEY = 'lidarhd.last';
export function autosaveLast() {
  if (!state.session || !state.store) return;
  try { localStorage.setItem(LAST_KEY, JSON.stringify(capture('Dernière scène'))); } catch { /* stockage plein : tant pis */ }
}
export function lastScene() {
  try { const s = JSON.parse(localStorage.getItem(LAST_KEY)); return s && Array.isArray(s.tiles) && s.tiles.length && s.view ? s : null; } catch { return null; }
}
export function initResume() {
  setInterval(autosaveLast, 15000);
  addEventListener('pagehide', autosaveLast);
  const sc = lastScene(); if (!sc || !$('resume')) return;
  const names = sc.tiles.map((t) => t.id).join(', ');
  setTimeout(() => {
    if (state.store || !$('viewer').hidden) return;
    $('resume-t').textContent = `Reprendre la dernière scène : ${sc.tiles.length > 1 ? sc.tiles.length + ' dalles' : names}`;
    $('resume').hidden = false;
    $('resume-go').onclick = () => { $('resume').hidden = true; openScene(sc); };
    $('resume-no').onclick = () => { $('resume').hidden = true; };
  }, 3600);
}
