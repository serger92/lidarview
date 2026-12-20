// Marche (yeux à 1,70 m du sol) et vol libre dans la scène : ZQSD / WASD ou flèches, souris pour regarder, molette pour la vitesse.
// La caméra de deck.gl tourne autour d'une cible : on la place à `DIST` mètres devant l'œil, dans la direction du regard.
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { groundZ } from './ground.js';
import { getView, goToView, setDepthRange, controllerOptions } from './render.js';
import { alongPath, angleDiff, getFlightPath, pathLength } from './flight.js';
import { getLang } from './i18n.js';
import { inSector, peaksAround } from './peaks.js';

export const EYE = 1.7, FOV = 50, DIST = 6, WALK_MS = 1.4, FLY_MS = 20;
const rad = (d) => (d * Math.PI) / 180;
export const CARDS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
// Points cardinaux : les lettres E et O changent de sens selon la langue (O = Ouest en français, Ost en allemand)
const LETTERS = { en: { O: 'W' }, de: { E: 'O', O: 'W' } };
export const cardinal = (deg, lang = getLang()) => {
  const fr = CARDS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16], m = LETTERS[lang];
  return m ? [...fr].map((c) => m[c] || c).join('') : fr;
};

// Distance de la caméra à sa cible (m) pour un zoom et une hauteur de vue (px), et zoom inverse
export const orbitDistance = (zoom, h) => h / 2 / Math.tan(rad(FOV / 2)) / 2 ** zoom;
export const zoomFor = (d, h) => Math.log2(h / 2 / Math.tan(rad(FOV / 2)) / d);

// Cible située à la distance d de l'œil dans la direction (cap, inclinaison) ; z multiplié par l'exagération verticale k
export function lookTarget(eye, heading, pitch, d, k = 1) {
  const h = rad(heading), p = rad(pitch);
  return [eye.x + d * Math.sin(h) * Math.cos(p), eye.y + d * Math.cos(h) * Math.cos(p), eye.z * k + d * Math.sin(p)];
}
export function walkView(eye, heading, pitch, k, viewH) {
  return { target: lookTarget(eye, heading, pitch, DIST, k), rotationX: -pitch, rotationOrbit: heading, zoom: zoomFor(DIST, viewH), maxZoom: 16 };
}
// Pas dans le plan : f avant/arrière, s droite/gauche (−1..1), dist en m
export function stepPos(p, heading, f, s, dist) {
  const h = rad(heading);
  let vx = Math.sin(h) * f + Math.cos(h) * s, vy = Math.cos(h) * f - Math.sin(h) * s;
  const n = Math.hypot(vx, vy);
  if (n > 1) { vx /= n; vy /= n; }
  return { x: p.x + vx * dist, y: p.y + vy * dist };
}

const KEYS = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', Space: 'u', KeyX: 'd' };
let depthZoom = null, mode = null, pos = { x: 0, y: 0, z: 0 }, heading = 0, pitch = -4, follow = 0, raf = 0, last = 0, mul = 1, saved = null, drag = null;
const held = new Set();
export const walking = () => !!mode;
export const walkPosition = () => (mode ? { ...pos, heading } : null);

function hud() {
  let h = $('walk-hud');
  if (!h) {
    h = document.createElement('div'); h.id = 'walk-hud'; h.className = 'glass'; h.hidden = true;
    h.innerHTML = '<span>Cap</span> <b id="wh-h"></b> · <span>Altitude</span> <b id="wh-z"></b> · <span>Vitesse</span> <b id="wh-v"></b> · <small>Échap pour sortir</small>';
    document.body.append(h);
  }
  return h;
}
function showHud() {
  const s = state.store, oz = s ? s.origin[2] : 0;
  $('wh-h').textContent = `${Math.round(((heading % 360) + 360) % 360)}° ${cardinal(heading)}`;
  $('wh-z').textContent = `${(pos.z + oz).toFixed(0)} m`;
  $('wh-v').textContent = `×${mul.toFixed(1)}`;
  drawStrip();
}
// Bande de cap : graduation tous les 5°, points cardinaux et sommets nommés devant soi (±50°), dès que les sommets sont chargés
let strip = null, nearList = [], nearAt = 0;
function drawStrip() {
  if (!strip) { strip = document.createElement('canvas'); strip.id = 'walk-strip'; strip.className = 'glass'; strip.width = 960; strip.height = 76; document.body.append(strip); }
  strip.hidden = false;
  const now = performance.now();
  if (now - nearAt > 600) { nearList = peaksAround(40); nearAt = now; }
  const g = strip.getContext('2d'), W = strip.width, H = strip.height, half = 50, px = W / (2 * half), cs = getComputedStyle(document.documentElement);
  const fg = cs.getPropertyValue('--text').trim() || '#fff', mu = cs.getPropertyValue('--muted').trim() || '#aaa', ac = cs.getPropertyValue('--accent').trim() || '#5aa9ff';
  g.clearRect(0, 0, W, H); g.textAlign = 'center';
  const base = ((heading % 360) + 360) % 360;
  g.fillStyle = mu; g.font = '22px system-ui';
  for (let a = Math.ceil((base - half) / 5) * 5; a <= base + half; a += 5) {
    const x = W / 2 + (a - base) * px, az = ((a % 360) + 360) % 360, big = az % 45 === 0;
    g.fillRect(x - 1, H - (big ? 22 : az % 15 === 0 ? 14 : 8), 2, big ? 22 : az % 15 === 0 ? 14 : 8);
    if (big) { g.fillStyle = az % 90 === 0 ? fg : mu; g.fillText(cardinal(az), x, H - 28); g.fillStyle = mu; }
  }
  g.fillStyle = ac; g.fillRect(W / 2 - 2, 0, 4, 14); // repère du cap
  const seen = [];
  g.font = '21px system-ui';
  for (const p of inSector(nearList, base, half).sort((a, b) => b.ang - a.ang).slice(0, 12)) {
    const x = W / 2 + p.rel * px;
    if (seen.some((q) => Math.abs(q - x) < 150)) continue;
    seen.push(x); g.fillStyle = ac; g.beginPath(); g.moveTo(x, 20); g.lineTo(x - 6, 30); g.lineTo(x + 6, 30); g.fill();
    g.fillStyle = fg; g.fillText(p.name.length > 18 ? p.name.slice(0, 17) + '…' : p.name, x, 20 - 1 < 0 ? 12 : 16);
  }
}
function setInfo(t) { if ($('walk-info')) $('walk-info').textContent = t; }

function apply() {
  const k = +$('zscale').value, vp = state.deck.getViewports()[0];
  const v = walkView(pos, heading, pitch, k, vp ? vp.height : innerHeight);
  if (depthZoom == null || Math.abs(v.zoom - depthZoom) > 0.02) { depthZoom = v.zoom; setDepthRange([2.5, 8000], v.zoom); } // voir loin même quand la caméra est à 6 m de sa cible
  goToView(v, 0);
  showHud();
}

function frame(now) {
  if (!mode) return;
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const s = state.store, g = state.ground;
  const run = held.has('Shift') ? 4 : 1;
  if (follow) {
    const path = getFlightPath(), L = pathLength(path);
    follow += WALK_MS * mul * run * dt;
    if (follow >= L) { follow = 0; setInfo('Fin du parcours.'); }
    else {
      const p = alongPath(path, follow);
      pos.x = p.x; pos.y = p.y;
      if (p.bearing != null) heading += angleDiff(heading, p.bearing) * Math.min(1, dt * 3);
    }
  }
  const f = (held.has('f') ? 1 : 0) - (held.has('b') ? 1 : 0), sd = (held.has('r') ? 1 : 0) - (held.has('l') ? 1 : 0);
  if (f || sd) {
    follow = 0;
    const v = (mode === 'fly' ? FLY_MS : WALK_MS) * mul * run;
    const n = stepPos(pos, heading, f, sd, v * dt), lim = s.radius * 1.1;
    pos.x = Math.max(-lim, Math.min(lim, n.x)); pos.y = Math.max(-lim, Math.min(lim, n.y));
  }
  const gz = g ? groundZ(g, pos.x, pos.y) : pos.z - EYE;
  if (mode === 'walk') pos.z += (gz + EYE - pos.z) * Math.min(1, dt * 8);
  else { const dz = ((held.has('u') ? 1 : 0) - (held.has('d') ? 1 : 0)) * 10 * mul * run * dt; pos.z = Math.max(gz + 0.5, pos.z + dz); }
  apply();
  raf = requestAnimationFrame(frame);
}

export function startWalk(m = 'walk', alongPathNow = false) {
  const s = state.store;
  if (!s) return;
  if (mode) stopWalk(false);
  if ($('fl-go').textContent.startsWith('■')) $('fl-go').click(); // le vol automatique et la marche se disputeraient la caméra
  saved = getView();
  const t = saved.target || [0, 0, 0], k = +$('zscale').value, lim = s.radius * 1.1;
  pos = { x: Math.max(-lim, Math.min(lim, t[0])), y: Math.max(-lim, Math.min(lim, t[1])), z: 0 };
  const path = getFlightPath();
  if (alongPathNow && path.length > 1) { pos.x = path[0].x; pos.y = path[0].y; follow = 0.001; }
  else follow = 0;
  pos.z = (state.ground ? groundZ(state.ground, pos.x, pos.y) : (t[2] / k) - EYE) + EYE;
  heading = saved.rotationOrbit ?? 0; pitch = -4; mul = 1; mode = m; held.clear();
  state.deck.setProps({ controller: false });
  state.pointMeters = m === 'walk' ? 0.04 : 0.2; hooks.refresh();
  document.body.classList.add('walking');
  hud().hidden = false;
  $('walk-go').textContent = '■ Sortir de la scène';
  setInfo(m === 'walk' ? 'ZQSD / WASD ou flèches : avancer. Souris : regarder. Maj : courir. Molette : vitesse.' : 'ZQSD / WASD ou flèches : avancer. Espace / X : monter, descendre. Souris : regarder. Maj : accélérer.');
  last = performance.now(); raf = requestAnimationFrame(frame);
}

export function stopWalk(restore = true) {
  if (!mode) return;
  mode = null; cancelAnimationFrame(raf); held.clear(); follow = 0;
  if (state.deck) { state.deck.setProps({ controller: controllerOptions() }); setDepthRange(null); }
  depthZoom = null; state.pointMeters = 0; if (state.store) hooks.refresh();
  document.body.classList.remove('walking');
  if ($('walk-hud')) $('walk-hud').hidden = true;
  if ($('walk-strip')) $('walk-strip').hidden = true;
  if ($('walk-go')) { $('walk-go').textContent = '▶ Entrer dans la scène'; setInfo(''); }
  if (restore && saved && state.store) goToView({ ...saved }, 600);
}
export const resetWalk = () => stopWalk(false);

// Tourne la tête vers un cap (panorama : clic sur un sommet)
export function lookAt(bearing) {
  if (mode) { heading = bearing; follow = 0; return; }
  goToView({ rotationOrbit: bearing }, 400);
}

export function initWalk() {
  $('walk-go').onclick = () => (mode ? stopWalk() : startWalk($('walk-mode').value));
  $('walk-path').onclick = () => {
    if (getFlightPath().length < 2) { setInfo('Trace d\'abord un parcours dans « Vol automatique » (au moins 2 points).'); return; }
    startWalk('walk', true);
  };
  const viewer = $('viewer');
  window.addEventListener('keydown', (e) => {
    if (!mode) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); stopWalk(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.key === 'Shift') { held.add('Shift'); return; }
    const k = KEYS[e.code];
    if (k) { held.add(k); e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  window.addEventListener('keyup', (e) => { if (e.key === 'Shift') held.delete('Shift'); const k = KEYS[e.code]; if (k) held.delete(k); }, true);
  window.addEventListener('blur', () => held.clear());
  viewer.addEventListener('pointerdown', (e) => { if (!mode || e.button !== 0) return; drag = { x: e.clientX, y: e.clientY }; viewer.setPointerCapture(e.pointerId); e.stopImmediatePropagation(); }, true);
  viewer.addEventListener('pointermove', (e) => {
    if (!mode || !drag) return;
    heading += (e.clientX - drag.x) * 0.18; pitch = Math.max(-85, Math.min(85, pitch - (e.clientY - drag.y) * 0.18)); follow = 0;
    drag = { x: e.clientX, y: e.clientY };
  }, true);
  const up = () => { drag = null; };
  viewer.addEventListener('pointerup', up, true); viewer.addEventListener('pointercancel', up, true);
  viewer.addEventListener('dblclick', (e) => { if (mode) e.stopImmediatePropagation(); }, true);
  viewer.addEventListener('wheel', (e) => { if (!mode) return; e.preventDefault(); e.stopImmediatePropagation(); mul = Math.max(0.25, Math.min(10, mul * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); }, { capture: true, passive: false });
}
