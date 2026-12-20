// Sélection au lasso : on cerne des points à l'écran, puis on les masque, on les isole ou on lit leurs statistiques.
// La sélection est mémorisée comme un volume (matrice de projection + contour à l'écran) : elle reste valable quand le nuage se complète.
import { $, classInfo } from './util.js';
import { state, hooks } from './state.js';
import { pointInRing, ringBox } from './geom.js';

// Garde un point du tracé s'il est à plus de `min` pixels du précédent
export function simplify(poly, min = 4) {
  const out = [];
  for (const p of poly) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) >= min) out.push(p); }
  return out;
}

// Fonction (x, y, z) → vrai si le point, projeté avec la matrice M (écran W × H, exagération verticale k), tombe dans le contour
export function makeInside(M, W, H, k, poly) {
  const [bx0, by0, bx1, by1] = ringBox(poly);
  return (x, y, z) => {
    const zk = z * k, w = M[3] * x + M[7] * y + M[11] * zk + M[15];
    if (w <= 0) return false;
    const X = ((M[0] * x + M[4] * y + M[8] * zk + M[12]) / w + 1) * 0.5 * W;
    if (X < bx0 || X > bx1) return false;
    const Y = (1 - (M[1] * x + M[5] * y + M[9] * zk + M[13]) / w) * 0.5 * H;
    return Y >= by0 && Y <= by1 && pointInRing(X, Y, poly);
  };
}

// Statistiques des points affichés qui tombent dans la sélection
export function lassoStats(shown, store, inside) {
  let n = 0, zMin = Infinity, zMax = -Infinity, zSum = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const cls = new Map();
  for (let i = 0; i < shown.m; i++) {
    const x = shown.pos[3 * i], y = shown.pos[3 * i + 1], z = shown.pos[3 * i + 2];
    if (!inside(x, y, z)) continue;
    n++; zSum += z; if (z < zMin) zMin = z; if (z > zMax) zMax = z;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    const c = store.cls[shown.idx[i]]; cls.set(c, (cls.get(c) || 0) + 1);
  }
  if (!n) return null;
  return { n, share: n / shown.m, zMin, zMax, zMean: zSum / n, width: x1 - x0, depth: y1 - y0, classes: [...cls].map(([c, m]) => ({ c, n: m })).sort((a, b) => b.n - a.n) };
}

let drawing = false, canvas = null, poly = [], nextId = 1;

export const lassoActive = () => !!state.lasso && state.lasso.mode !== 'pending';

function table(st, oz, store) {
  const f = (v) => v.toLocaleString(undefined, { maximumFractionDigits: 0 });
  const rows = [['Points', `${f(st.n)} (${(st.share * 100).toFixed(1)} %)`], ['Altitude', `${(st.zMin + oz).toFixed(1)} – ${(st.zMax + oz).toFixed(1)} m`], ['Altitude moyenne', `${(st.zMean + oz).toFixed(1)} m`], ['Étendue', `${st.width.toFixed(0)} × ${st.depth.toFixed(0)} m`]];
  for (const { c, n } of st.classes.slice(0, 4)) rows.push([classInfo(c)[0], `${(100 * n / st.n).toFixed(0)} %`]);
  $('lasso-table').innerHTML = rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
}

function clearOutline() { if (canvas) canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height); }
function outline(p, closed) {
  const c = canvas.getContext('2d');
  c.clearRect(0, 0, canvas.width, canvas.height);
  if (p.length < 2) return;
  c.beginPath(); c.moveTo(p[0][0], p[0][1]); for (const q of p.slice(1)) c.lineTo(q[0], q[1]);
  if (closed) c.closePath();
  c.fillStyle = 'rgba(90,169,255,.18)'; if (closed) c.fill();
  c.setLineDash([6, 4]); c.lineWidth = 2; c.strokeStyle = '#5aa9ff'; c.stroke();
}

function syncButtons() {
  const has = !!state.lasso, on = lassoActive();
  $('lasso-hide').disabled = !has; $('lasso-iso').disabled = !has; $('lasso-clear').disabled = !has;
  $('lasso-hide').classList.toggle('active', on && state.lasso.mode === 'hide');
  $('lasso-iso').classList.toggle('active', on && state.lasso.mode === 'isolate');
  $('lasso-draw').textContent = drawing ? 'Annuler le dessin' : 'Dessiner un lasso';
}

function setMode(m) { state.lasso.mode = m; clearOutline(); syncButtons(); hooks.render(); }

export function clearLasso() {
  const was = lassoActive();
  state.lasso = null; stopDrawing(); clearOutline();
  if ($('lasso-table')) { $('lasso-table').innerHTML = ''; $('lasso-info').textContent = ''; syncButtons(); }
  if (was && state.store) hooks.render();
}
export const resetLasso = () => { state.lasso = null; stopDrawing(); if ($('lasso-table')) { $('lasso-table').innerHTML = ''; $('lasso-info').textContent = ''; syncButtons(); } };

function stopDrawing() { drawing = false; poly = []; if (canvas) { canvas.style.pointerEvents = 'none'; canvas.hidden = true; } }

function finish() {
  const p = simplify(poly, 3);
  stopDrawing();
  if (p.length < 3 || !state.shown) { clearOutline(); syncButtons(); return; }
  const vp = state.deck.getViewports()[0], k = +$('zscale').value, oz = state.store.origin[2];
  const inside = makeInside(vp.viewProjectionMatrix, vp.width, vp.height, k, p);
  const st = lassoStats(state.shown, state.store, inside);
  if (!st) { $('lasso-info').textContent = 'Aucun point dans le contour.'; $('lasso-table').innerHTML = ''; clearOutline(); syncButtons(); return; }
  state.lasso = { mode: 'pending', inside, id: nextId++ };
  canvas.hidden = false; outline(p, true);
  $('lasso-info').textContent = 'Choisis : masquer ou isoler ces points (la sélection traverse toute la profondeur de la vue).';
  table(st, oz, state.store);
  syncButtons();
}

export function initLasso() {
  canvas = document.createElement('canvas'); canvas.id = 'lasso-canvas'; canvas.hidden = true; $('viewer').append(canvas);
  const fit = () => { const r = $('viewer').getBoundingClientRect(); canvas.width = r.width; canvas.height = r.height; };
  fit(); addEventListener('resize', fit);
  hooks.sigParts.push(() => (lassoActive() ? [state.lasso.mode, state.lasso.id] : 0));
  hooks.viewListeners.push(() => { if (state.lasso?.mode === 'pending' && !drawing) clearOutline(); });
  $('lasso-draw').onclick = () => {
    if (drawing) { stopDrawing(); clearOutline(); syncButtons(); return; }
    if (!state.shown) return;
    fit(); drawing = true; poly = []; canvas.hidden = false; canvas.style.pointerEvents = 'auto'; clearOutline();
    $('lasso-info').textContent = 'Maintiens le bouton de la souris et entoure la zone, puis relâche.';
    syncButtons();
  };
  const pt = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  let down = false;
  canvas.addEventListener('pointerdown', (e) => { if (!drawing) return; down = true; poly = [pt(e)]; canvas.setPointerCapture(e.pointerId); e.preventDefault(); });
  canvas.addEventListener('pointermove', (e) => { if (!drawing || !down) return; poly.push(pt(e)); outline(poly, false); });
  canvas.addEventListener('pointerup', () => { if (drawing && down) { down = false; finish(); } });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawing) { e.stopImmediatePropagation(); stopDrawing(); clearOutline(); syncButtons(); } }, true);
  $('lasso-hide').onclick = () => state.lasso && setMode('hide');
  $('lasso-iso').onclick = () => state.lasso && setMode('isolate');
  $('lasso-clear').onclick = clearLasso;
  syncButtons();
}
