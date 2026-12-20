// Film cinématique : un plan-séquence automatique (balayage LiDAR, descente, orbite, rasant, retour), avec enregistrement vidéo WebM facultatif.
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { getView, goToView, afterRender } from './render.js';
import { toneFilter } from './adv3d.js';
import { tr } from './i18n.js';
import { startScan, stopScan, scan } from './scan.js';
import { isPresenting, setPresent } from './present.js';

// Interpolation Catmull-Rom d'une suite de valeurs à pas régulier : t ∈ [0, n−1], passe par chaque valeur, sans à-coup entre les plans
export function spline(vals, t) {
  const n = vals.length; if (n === 1) return vals[0];
  const x = Math.max(0, Math.min(n - 1, t)), i = Math.min(n - 2, Math.floor(x)), u = x - i;
  const p0 = vals[Math.max(0, i - 1)], p1 = vals[i], p2 = vals[i + 1], p3 = vals[Math.min(n - 1, i + 2)];
  return 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);
}

// Plans du film : cap (°), inclinaison (°) et zoom relatif à la vue de départ
export const SHOTS = [
  { orbit: 0, tilt: 62, zoom: -0.3 },
  { orbit: 70, tilt: 52, zoom: 0.2 },
  { orbit: 150, tilt: 40, zoom: 0.9 },
  { orbit: 230, tilt: 68, zoom: 0.6 },
  { orbit: 310, tilt: 48, zoom: 0.3 },
  { orbit: 360, tilt: 58, zoom: -0.1 },
];
export const poseAt = (u, shots = SHOTS) => { const t = Math.max(0, Math.min(1, u)) * (shots.length - 1); return { orbit: spline(shots.map((s) => s.orbit), t), tilt: spline(shots.map((s) => s.tilt), t), zoom: spline(shots.map((s) => s.zoom), t) }; };

// Légende du film : titre d'ouverture, puis mention des données à la fin. u ∈ [0, 1], dur en secondes → { title, sub, alpha } ou null
export function captionAt(u, dur, label = '') {
  const t = u * dur, fade = (a, b, x) => Math.max(0, Math.min(1, (x - a) / (b - a)));
  if (t < dur - 5) { const a = Math.min(fade(0.6, 1.6, t), 1 - fade(4.2, 5.2, t)); return a > 0 ? { title: 'LidarView', sub: label, alpha: a } : null; }
  const a = Math.min(fade(dur - 4.4, dur - 3.4, t), 1 - fade(dur - 0.6, dur, t)); return a > 0 ? { title: 'LidarView', sub: 'Données IGN LiDAR HD · Licence Ouverte', alpha: a } : null;
}

let comp = null, compCtx = null, filmU = 0, filmDur = 30, filmLabel = '';
function drawCaption(g, w, h, cap) {
  if (!cap) return;
  g.save(); g.globalAlpha = cap.alpha; g.textAlign = 'left';
  const s = Math.max(w, h) / 1100, x = 48 * s, y = h - 70 * s;
  const grad = g.createLinearGradient(0, h - 200 * s, 0, h); grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,.55)'); g.fillStyle = grad; g.fillRect(0, h - 200 * s, w, 200 * s);
  g.fillStyle = '#fff'; g.font = `700 ${46 * s}px system-ui, -apple-system, sans-serif`; g.fillText(cap.title, x, y);
  g.fillStyle = 'rgba(220,235,255,.9)'; g.font = `${20 * s}px system-ui, -apple-system, sans-serif`; g.fillText(cap.sub || '', x, y + 34 * s);
  g.restore();
}
// Image enregistrée = canvas 3D + réglages de ton + légende (le canvas WebGL seul n'a ni l'un ni l'autre)
function composite() {
  const src = state.deck?.getCanvas?.(); if (!comp || !src) return;
  if (comp.width !== src.width || comp.height !== src.height) { comp.width = src.width; comp.height = src.height; }
  compCtx.filter = toneFilter().replace(/ ?url\([^)]*\)/, '');
  compCtx.drawImage(src, 0, 0); compCtx.filter = 'none';
  const cap = captionAt(filmU, filmDur, filmLabel); drawCaption(compCtx, comp.width, comp.height, cap && { ...cap, sub: tr(cap.sub) });
}

let playing = 0, raf = 0, rec = null, presented = false, v0 = null;

function stopRecording() {
  if (rec && rec.state !== 'inactive') rec.stop();
  rec = null; comp = null; compCtx = null;
}

export function stopFilm(restore = true) {
  if (!playing) return;
  playing = 0; cancelAnimationFrame(raf); stopRecording();
  if (restore && v0) goToView({ rotationX: v0.rotationX, rotationOrbit: v0.rotationOrbit, zoom: v0.zoom }, 700);
  if (presented) { presented = false; setPresent(false); }
  $('film-go').textContent = '🎬 Lancer le film'; document.body.classList.remove('filming'); $('film-cap').hidden = true;
}

function startRecording() {
  const canvas = state.deck?.getCanvas?.(); if (!canvas || typeof MediaRecorder === 'undefined') return null;
  comp = document.createElement('canvas'); comp.width = canvas.width; comp.height = canvas.height; compCtx = comp.getContext('2d'); if (!comp.captureStream) return null;
  const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'], mimeType = types.find((t) => MediaRecorder.isTypeSupported(t));
  const chunks = [], r = new MediaRecorder(comp.captureStream(30), mimeType ? { mimeType, videoBitsPerSecond: 8e6 } : { videoBitsPerSecond: 8e6 });
  r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  r.onstop = () => {
    if (!chunks.length) return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' })); a.download = `lidarview-film-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.webm`;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  r.start(500); return r;
}

export function startFilm() {
  if (!state.store || !state.deck) return;
  if (playing) { stopFilm(); return; }
  stopScan();
  const dur = +$('film-dur').value * 1000, token = (playing = Date.now());
  filmDur = dur / 1000; filmU = 0; filmLabel = state.session ? [...state.session.tiles.keys()].join(' · ') : ''; $('film-cap').hidden = false;
  v0 = getView(); presented = !isPresenting(); if (presented) setPresent(true);
  document.body.classList.add('filming'); $('film-go').textContent = '■ Arrêter le film';
  rec = $('film-rec').checked ? startRecording() : null;
  $('film-info').textContent = rec ? 'Enregistrement en cours — le fichier .webm sera téléchargé à la fin.' : '';
  setTimeout(() => { if (playing === token) startScan(() => hooks.refresh()); }, 300); // le nuage se révèle pendant le premier plan
  const t0 = performance.now();
  const tick = (now) => {
    if (playing !== token) return;
    const u = Math.min(1, (now - t0) / dur), p = poseAt(u); filmU = u; showCaption(captionAt(u, filmDur, filmLabel), true);
    goToView({ rotationOrbit: (v0.rotationOrbit ?? 0) + p.orbit, rotationX: p.tilt, zoom: (v0.zoom ?? 0) + p.zoom }, 0);
    if (u >= 1) { setTimeout(() => { if (playing === token) stopFilm(false); }, 600); playing = token; return; }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

function showCaption(cap) {
  const el = $('film-cap'); el.style.opacity = cap ? cap.alpha : 0;
  if (cap) { $('film-cap-t').textContent = cap.title; $('film-cap-s').textContent = tr(cap.sub || ''); }
}

export function initCinema() {
  afterRender.push(() => { if (rec && playing) composite(); });
  $('film-go').onclick = startFilm;
  $('btn-film').onclick = startFilm;
  const halt = () => { if (playing) stopFilm(false); };
  for (const ev of ['pointerdown', 'wheel']) $('viewer').addEventListener(ev, halt, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && playing) { e.stopImmediatePropagation(); stopFilm(false); } }, true);
  $('film-rec').disabled = typeof MediaRecorder === 'undefined';
}
export const resetCinema = () => { stopFilm(false); if ($('film-info')) $('film-info').textContent = ''; };
