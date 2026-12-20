// Vol automatique : orbite continue autour de la cible, ou survol d'un parcours tracé sur le nuage (la caméra suit le sol et regarde dans le sens de la marche).
import { PathLayer, ScatterplotLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { groundZ } from './ground.js';
import { pickPoint } from './measure.js';
import { takeDraw, dropDraw } from './drawlock.js';
import { getView, goToView } from './render.js';

const ORBIT_DEG_S = [5, 12, 25]; // lent, moyen, rapide
const PATH_M_S = [10, 30, 80];
let path = [], drawing = false, flying = 0, raf = 0;

// ---------- Géométrie du parcours (pure) ----------
export const pathLength = (p) => p.reduce((t, q, i) => (i ? t + Math.hypot(q.x - p[i - 1].x, q.y - p[i - 1].y) : 0), 0);

// Position à la distance d le long de la ligne brisée p (bornée aux extrémités) et cap (° depuis le nord, sens horaire) de la marche
export function alongPath(p, d, look = 20) {
  const at = (s) => {
    let acc = 0;
    for (let i = 1; i < p.length; i++) {
      const L = Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
      if (s <= acc + L || i === p.length - 1) { const u = L ? Math.min(1, Math.max(0, (s - acc) / L)) : 0; return { x: p[i - 1].x + (p[i].x - p[i - 1].x) * u, y: p[i - 1].y + (p[i].y - p[i - 1].y) * u }; }
      acc += L;
    }
    return { x: p[0].x, y: p[0].y };
  };
  const a = at(d), b = at(d + look);
  const bearing = Math.hypot(b.x - a.x, b.y - a.y) > 1e-6 ? ((Math.atan2(b.x - a.x, b.y - a.y) * 180) / Math.PI + 360) % 360 : null;
  return { ...a, bearing };
}
// Différence d'angle la plus courte (°) de a vers b, dans [−180, 180[
export const angleDiff = (a, b) => ((((b - a) % 360) + 540) % 360) - 180;

// ---------- Vol ----------
export const flightDrawing = () => drawing;
export const getFlightPath = () => path;
export function setFlightPath(p) { path = p.map((q) => ({ ...q })); info(); hooks.refresh(); }

function info() {
  const L = pathLength(path);
  $('fl-info').textContent = drawing ? `Clique des points sur le nuage (${path.length}). « Terminer le tracé » pour valider.` : path.length ? `${path.length} points · ${L >= 1000 ? (L / 1000).toFixed(2) + ' km' : Math.round(L) + ' m'}` : 'Aucun parcours tracé.';
  $('fl-draw').textContent = drawing ? 'Terminer le tracé' : 'Tracer le parcours';
  $('fl-draw').classList.toggle('active', drawing);
}

function stop() {
  if (!flying) return;
  flying = 0; cancelAnimationFrame(raf);
  $('fl-go').textContent = '▶ Démarrer';
}

function start() {
  const s = state.store;
  if (!s) return;
  const mode = $('fl-mode').value, speed = +$('fl-speed').value;
  if (mode === 'path' && path.length < 2) { $('fl-info').textContent = 'Trace d\'abord un parcours (au moins 2 points).'; return; }
  drawing = false; info();
  const token = (flying = Date.now()), v0 = getView(), k = +$('zscale').value;
  $('fl-go').textContent = '■ Arrêter';
  let t0 = performance.now(), last = t0, heading = v0.rotationOrbit ?? 0;
  if (mode === 'path') { const a = alongPath(path, 0); if (a.bearing != null) heading = a.bearing; }
  const tick = (now) => {
    if (flying !== token) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (mode === 'orbit') {
      const dir = $('fl-reverse').checked ? -1 : 1;
      goToView({ rotationOrbit: (v0.rotationOrbit ?? 0) + (dir * ORBIT_DEG_S[speed] * (now - t0)) / 1000 }, 0); // fonction du temps écoulé : indépendant de la cadence d'images
    } else {
      const L = pathLength(path), d = (PATH_M_S[speed] * (now - t0)) / 1000;
      if (d >= L) { if ($('fl-loop').checked) { t0 = now; heading = alongPath(path, 0).bearing ?? heading; } else { stop(); return; } }
      const p = alongPath(path, Math.min(d, L));
      if (p.bearing != null) heading += angleDiff(heading, p.bearing) * Math.min(1, dt * 2.5); // virage progressif
      const z = state.ground ? groundZ(state.ground, p.x, p.y) + 3 : v0.target[2] / k;
      goToView({ target: [p.x, p.y, z * k], rotationOrbit: heading }, 0);
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

function layers(k) {
  if (!path.length) return [];
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], noDepth = { depthCompare: 'always', depthWriteEnabled: false };
  return [
    ...(path.length > 1 ? [new PathLayer({ id: 'flight-path', data: [{ path: path.map((p) => [p.x, p.y, p.z + 1]) }], getPath: (d) => d.path, getColor: [60, 200, 255], getWidth: 3, widthUnits: 'pixels', modelMatrix: m, parameters: noDepth })] : []),
    new ScatterplotLayer({ id: 'flight-pts', data: path, getPosition: (p) => [p.x, p.y, p.z + 1], getFillColor: [60, 200, 255], getLineColor: [255, 255, 255], stroked: true, lineWidthUnits: 'pixels', getLineWidth: 2, radiusUnits: 'pixels', getRadius: 5, modelMatrix: m, parameters: noDepth }),
  ];
}

export function resetFlight() { stop(); path = []; drawing = false; if ($('fl-info')) info(); }

export function initFlight() {
  hooks.layerProviders.push(layers);
  const mode = () => { $('fl-path-box').hidden = $('fl-mode').value !== 'path'; $('fl-orbit-box').hidden = $('fl-mode').value !== 'orbit'; };
  $('fl-mode').onchange = () => { stop(); mode(); };
  $('fl-go').onclick = () => (flying ? stop() : start());
  const endDraw = () => { if (!drawing) return; drawing = false; document.body.classList.remove('measuring'); info(); hooks.refresh(); };
  $('fl-draw').onclick = () => { stop(); drawing = !drawing; if (drawing) takeDraw('flight', endDraw); else dropDraw('flight'); document.body.classList.toggle('measuring', drawing); info(); hooks.refresh(); };
  $('fl-clear').onclick = () => { stop(); path = []; drawing = false; document.body.classList.remove('measuring'); info(); hooks.refresh(); };
  // clic (sans glissement) pendant le tracé : ajoute un point du nuage ; un geste de l'utilisateur interrompt le vol
  let down = null;
  const v = $('viewer');
  v.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; if (flying) stop(); });
  v.addEventListener('pointerup', (e) => {
    if (!drawing || !down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t;
    down = null;
    if (moved > 5 || dt > 600) return;
    const p = pickPoint(e.clientX, e.clientY, 8);
    if (p) { path.push({ x: p.x, y: p.y, z: p.z }); info(); hooks.refresh(); }
  });
  addEventListener('keydown', (e) => {
    if (e.target.matches?.('input, select, textarea')) return;
    if (drawing && e.key === 'Backspace') { path.pop(); info(); hooks.refresh(); e.preventDefault(); }
    else if (e.key === 'Escape' && (drawing || flying)) { stop(); if (drawing) { drawing = false; document.body.classList.remove('measuring'); info(); } }
  });
  mode(); info();
}
