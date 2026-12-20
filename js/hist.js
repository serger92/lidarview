// Histogramme des altitudes : on glisse sur le graphique pour ne garder que cette tranche d'altitude.
import { $ } from './util.js';
import { state } from './state.js';
import { setAltWindow } from './cut.js';

// Effectifs par tranche d'altitude entre lo et hi (altitudes relatives à l'origine) ; ignore les classes masquées
export function altHistogram(pos, cls, n, lo, hi, bins, hidden) {
  const h = new Uint32Array(bins), span = hi - lo;
  if (!(span > 0)) return h;
  for (let i = 0; i < n; i++) {
    if (hidden && hidden.has(cls[i])) continue;
    const b = Math.floor(((pos[3 * i + 2] - lo) / span) * bins);
    if (b >= 0 && b < bins) h[b]++; else if (b === bins) h[bins - 1]++;
  }
  return h;
}

const BINS = 64;
let counts = null, lastN = -1, lastKey = '', drag = null;

export function drawHist() {
  const c = $('alt-hist'), s = state.store;
  if (!c || !s) return;
  const lo = +$('alt-min').min, hi = +$('alt-min').max, oz = s.origin[2];
  const key = `${s.n}|${lo}|${hi}|${[...state.hidden].join()}`;
  if (key !== lastKey) { counts = altHistogram(s.pos, s.cls, s.n, lo - oz, hi - oz, BINS, state.hidden); lastKey = key; lastN = s.n; }
  const g = c.getContext('2d'), W = c.width, H = c.height, max = Math.max(1, ...counts);
  g.clearRect(0, 0, W, H);
  const a = (+$('alt-min').value - lo) / (hi - lo || 1), b = (+$('alt-max').value - lo) / (hi - lo || 1);
  g.fillStyle = 'rgba(90,169,255,.16)'; g.fillRect(a * W, 0, (b - a) * W, H);
  const bw = W / BINS;
  for (let i = 0; i < BINS; i++) {
    const v = Math.sqrt(counts[i] / max) * (H - 4), x = i * bw, inWin = (i + 0.5) / BINS >= a && (i + 0.5) / BINS <= b;
    g.fillStyle = inWin ? '#5aa9ff' : 'rgba(150,160,175,.55)';
    g.fillRect(x + 0.5, H - v, Math.max(1, bw - 1), v);
  }
}

export function initHist() {
  const c = $('alt-hist');
  if (!c) return;
  const at = (e) => { const r = c.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
  const lo = () => +$('alt-min').min, hi = () => +$('alt-min').max;
  const set = (u, v) => { const [p, q] = u < v ? [u, v] : [v, u]; setAltWindow(Math.round(lo() + p * (hi() - lo())), Math.round(lo() + q * (hi() - lo()))); drawHist(); };
  c.addEventListener('pointerdown', (e) => { drag = at(e); c.setPointerCapture(e.pointerId); });
  c.addEventListener('pointermove', (e) => { if (drag != null) set(drag, at(e)); });
  c.addEventListener('pointerup', (e) => { if (drag == null) return; const u = at(e); if (Math.abs(u - drag) < 0.01) set(Math.max(0, u - 1 / BINS), Math.min(1, u + 1 / BINS)); drag = null; });
  c.addEventListener('dblclick', () => { $('alt-reset').click(); drawHist(); });
  const det = $('altitude');
  setInterval(() => { if (det.open && !det.hidden && state.store && (state.store.n !== lastN)) drawHist(); }, 1500);
  det.addEventListener('toggle', () => det.open && drawHist());
  for (const id of ['alt-min', 'alt-max', 'alt-reset']) $(id).addEventListener(id === 'alt-reset' ? 'click' : 'input', () => setTimeout(drawHist, 0));
  $('classes').addEventListener('change', () => setTimeout(drawHist, 50));
}
