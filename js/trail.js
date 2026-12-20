// Profil en long d'un chemin : on clique des points au sol, l'altitude est lue sur la grille du sol.
// Dénivelés cumulés, pente maximale, temps de marche (fonction de Tobler) et courbe d'altitude.
import { PathLayer, ScatterplotLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { groundZ } from './ground.js';
import { fmtM } from './units.js';
import { pickPoint, tapGuard } from './measure.js';
import { pointHistory, undoKey } from './undo.js';
const hist = pointHistory();
import { takeDraw, dropDraw } from './drawlock.js';
import { getFlightPath } from './flight.js';

// Pure : échantillonne le chemin pts [{x, y}] tous les `step` m sur la grille du sol g.
// Renvoie { samples: [{ d, z }], length, up, down, zMin, zMax, maxSlope (en %, sur ~20 m), minutes }
export function trailProfile(g, pts, step = 2) {
  const raw = [];
  let d = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.round(L / step));
    for (let k = 0; k < n; k++) { const t = k / n; raw.push({ d: d + L * t, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
    d += L;
  }
  if (pts.length) { const q = pts[pts.length - 1]; raw.push({ d, x: q.x, y: q.y }); }
  const zs = raw.map((p) => groundZ(g, p.x, p.y)), w = 2; // moyenne glissante sur ±2 échantillons : gomme le bruit de la grille
  const samples = raw.map((p, i) => {
    let s = 0, c = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(raw.length - 1, i + w); j++) { s += zs[j]; c++; }
    return { d: p.d, z: s / c, x: p.x, y: p.y };
  });
  let up = 0, down = 0, minutes = 0, maxSlope = 0, zMin = Infinity, zMax = -Infinity;
  const span = Math.max(1, Math.round(20 / step));
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]; zMin = Math.min(zMin, s.z); zMax = Math.max(zMax, s.z);
    if (i) {
      const dd = s.d - samples[i - 1].d, dz = s.z - samples[i - 1].z;
      if (dz > 0) up += dz; else down -= dz;
      if (dd > 0) { const v = 6 * Math.exp(-3.5 * Math.abs(dz / dd + 0.05)); minutes += dd / ((v * 1000) / 60); } // Tobler : km/h selon la pente
    }
    if (i >= span) { const q = samples[i - span], dd = s.d - q.d; if (dd > 0) maxSlope = Math.max(maxSlope, (Math.abs(s.z - q.z) / dd) * 100); }
  }
  return { samples, length: d, up, down, zMin: samples.length ? zMin : NaN, zMax: samples.length ? zMax : NaN, maxSlope, minutes };
}

let path = [], drawing = false, prof = null, hover = -1;
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')}` : `${Math.round(m)} min`);

function chart() {
  const c = $('trail-chart'); if (!c) return;
  const g = c.getContext('2d'), W = c.width, H = c.height, cs = getComputedStyle(document.documentElement);
  g.clearRect(0, 0, W, H);
  if (!prof || prof.samples.length < 2) return;
  const oz = state.store.origin[2], lo = prof.zMin, hi = Math.max(prof.zMax, lo + 1), padY = 14, x = (d) => (d / prof.length) * (W - 8) + 4, y = (z) => H - padY - ((z - lo) / (hi - lo)) * (H - padY * 2);
  const acc = cs.getPropertyValue('--accent').trim() || '#5aa9ff', mu = cs.getPropertyValue('--muted').trim() || '#888', fg = cs.getPropertyValue('--text').trim() || '#fff';
  g.beginPath(); g.moveTo(x(0), H - padY);
  for (const s of prof.samples) g.lineTo(x(s.d), y(s.z));
  g.lineTo(x(prof.length), H - padY); g.closePath(); g.globalAlpha = 0.25; g.fillStyle = acc; g.fill(); g.globalAlpha = 1;
  g.beginPath(); prof.samples.forEach((s, i) => (i ? g.lineTo(x(s.d), y(s.z)) : g.moveTo(x(s.d), y(s.z)))); g.strokeStyle = acc; g.lineWidth = 2; g.stroke();
  g.fillStyle = mu; g.font = '10px system-ui'; g.textAlign = 'left'; g.fillText(fmtM(hi + oz, 0), 4, 10); g.fillText(fmtM(lo + oz, 0), 4, H - 3);
  g.textAlign = 'right'; g.fillText(fmtM(prof.length, 0), W - 4, H - 3);
  if (hover >= 0 && prof.samples[hover]) { const s = prof.samples[hover]; g.fillStyle = fg; g.fillRect(x(s.d) - 0.5, 0, 1, H - padY); g.beginPath(); g.arc(x(s.d), y(s.z), 3.5, 0, 7); g.fill(); }
}

function update() {
  const s = state.store, g = state.ground;
  if (!s || !g || path.length < 2) {
    prof = null; $('trail-info').textContent = path.length ? 'Ajoute au moins un deuxième point.' : '';
    $('trail-table').innerHTML = ''; chart(); hooks.refresh?.(); hooks.render(); return;
  }
  prof = trailProfile(g, path);
  const oz = s.origin[2];
  $('trail-table').innerHTML = [
    ['Longueur', fmtM(prof.length, 0)], ['Dénivelé positif', '+' + fmtM(prof.up, 0)], ['Dénivelé négatif', '−' + fmtM(prof.down, 0)],
    ['Altitude min / max', `${fmtM(prof.zMin + oz, 0)} / ${fmtM(prof.zMax + oz, 0)}`], ['Pente maximale (sur 20 m)', `${prof.maxSlope.toFixed(0)} %`],
    ['Temps de marche estimé', fmtMin(prof.minutes)],
  ].map(([a, b]) => `<tr><td>${a}</td><td><b>${b}</b></td></tr>`).join('');
  $('trail-info').textContent = `${path.length} ·`;
  chart(); hooks.render();
}

function layers(k) {
  if (!path.length) return [];
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], g = state.ground, z = (p) => (g ? groundZ(g, p.x, p.y) : p.z || 0) + 1;
  const line = prof ? prof.samples.map((s) => [s.x, s.y, s.z + 1]) : path.map((p) => [p.x, p.y, z(p)]);
  return [
    ...(path.length > 1 ? [new PathLayer({ id: 'trail-path', data: [{ path: line }], getPath: (d) => d.path, getColor: [255, 190, 60], getWidth: 3.5, widthUnits: 'pixels', modelMatrix: m, parameters: { depthCompare: 'always', depthWriteEnabled: false } })] : []),
    new ScatterplotLayer({ id: 'trail-pts', data: path, getPosition: (p) => [p.x, p.y, z(p)], getFillColor: [255, 190, 60], getLineColor: [255, 255, 255], stroked: true, lineWidthUnits: 'pixels', getLineWidth: 2, radiusUnits: 'pixels', getRadius: 5, modelMatrix: m, parameters: { depthCompare: 'always', depthWriteEnabled: false } }),
  ];
}

function stopDrawing() { dropDraw('trail'); drawing = false; $('trail-draw').textContent = '✎ Tracer le chemin'; $('viewer').style.cursor = ''; }
export const getTrail = () => path.map((p) => ({ x: p.x, y: p.y }));
export function setTrail(p) { path = p.map((q) => ({ x: q.x, y: q.y })); update(); }
export function resetTrail() { hist.clear(); path = []; prof = null; hover = -1; if ($('trail-draw')) { stopDrawing(); $('trail-info').textContent = ''; $('trail-table').innerHTML = ''; chart(); } }

export function initTrail() {
  hooks.layerProviders.push(layers);
  $('trail-draw').onclick = () => { if (drawing) { stopDrawing(); return; } takeDraw('trail', stopDrawing); drawing = true; $('trail-draw').textContent = '■ Terminer le tracé'; $('viewer').style.cursor = 'crosshair'; $('trail-info').textContent = 'Clique les points du chemin sur le sol ; Retour arrière annule le dernier.'; };
  $('trail-clear').onclick = () => { resetTrail(); hooks.render(); };
  $('trail-flight').onclick = () => { const f = getFlightPath(); if (f.length < 2) { $('trail-info').textContent = 'Aucun tracé dans « Vol automatique ».'; return; } path = f.map((p) => ({ x: p.x, y: p.y })); update(); };
  const tap = tapGuard($('viewer'));
  $('viewer').addEventListener('click', (e) => {
    if (!tap(e) || !drawing) return; // un glissement (rotation de la vue) n'ajoute pas de point
    const p = pickPoint(e.clientX, e.clientY); if (!p) return;
    e.stopImmediatePropagation(); e.preventDefault();
    hist.added(); path.push({ x: p.x, y: p.y }); update();
  }, true);
  window.addEventListener('keydown', (e) => {
    if (!drawing || e.target.matches?.('input, select, textarea')) return;
    const act = undoKey(e);
    if (act === 'undo') { if (hist.undo(path)) update(); e.preventDefault(); }
    else if (act === 'redo') { if (hist.redo(path)) update(); e.preventDefault(); }
    else if (e.key === 'Escape' || e.key === 'Enter') stopDrawing();
  });
  const c = $('trail-chart');
  c.onpointermove = (e) => {
    if (!prof) return;
    const r = c.getBoundingClientRect(), d = ((e.clientX - r.left) / r.width * c.width - 4) / (c.width - 8) * prof.length;
    hover = Math.max(0, Math.min(prof.samples.length - 1, Math.round(d / (prof.length / (prof.samples.length - 1)))));
    const s = prof.samples[hover];
    $('trail-info').textContent = `${fmtM(s.d, 0)} · ${fmtM(s.z + state.store.origin[2], 0)}`; chart();
  };
  c.onpointerleave = () => { hover = -1; if (prof) $('trail-info').textContent = `${path.length} ·`; chart(); };
}
