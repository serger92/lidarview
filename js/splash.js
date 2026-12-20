// Écran de démarrage : un balayage LiDAR révèle un relief de points sur fond sombre, puis le logo s'efface.
import { $ } from './util.js';

const HOLD = 2600;

// Relief factice : collines sinusoïdales, points colorés par l'altitude comme dans l'application
function terrain(w, h) {
  const pts = [], cols = 90, rows = 34, hz = h * 0.52;
  for (let r = 0; r < rows; r++) for (let c = 0; c <= cols; c++) {
    const u = c / cols, v = r / rows, x = u * w, depth = 0.25 + v * 0.75;
    const z = (Math.sin(u * 7 + 1) * 0.5 + Math.sin(u * 17 + v * 5) * 0.25 + Math.sin(u * 3 - 1) * 0.6) * 55 * depth;
    pts.push({ x, y: hz + v * h * 0.42 - z, u, d: Math.hypot(u - 0.5, (v - 0.1) * 0.9), z, s: 1 + depth * 1.6 });
  }
  return pts;
}
const colorOf = (z) => { const t = Math.max(0, Math.min(1, (z + 40) / 110)), st = [[59, 130, 246], [47, 191, 113], [242, 193, 78], [255, 107, 94]], f = t * 3, i = Math.min(2, Math.floor(f)), k = f - i; return st[i].map((a, j) => Math.round(a + (st[i + 1][j] - a) * k)); };

export function initSplash() {
  const el = $('splash'); if (!el) return;
  const cv = $('splash-cv'), ctx = cv.getContext('2d'), dpr = Math.min(2, devicePixelRatio || 1), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const w = (cv.width = innerWidth * dpr), h = (cv.height = innerHeight * dpr), pts = terrain(w, h), t0 = performance.now();
  let raf = 0;
  const close = () => { cancelAnimationFrame(raf); el.classList.add('out'); setTimeout(() => el.remove(), 800); };
  el.onclick = close;
  const frame = (now) => {
    const t = (now - t0) / 1000, front = (t - 0.3) * 0.55; // rayon du balayage (0 → 1 sur ~1,8 s)
    ctx.clearRect(0, 0, w, h);
    for (const p of pts) {
      const age = front - p.d; if (age < 0) continue;
      const glow = Math.max(0, 1 - age * 7), [r, g, b] = colorOf(p.z), a = Math.min(1, age * 5) * 0.85;
      ctx.fillStyle = `rgba(${Math.min(255, r + glow * 160)},${Math.min(255, g + glow * 160)},${Math.min(255, b + glow * 160)},${a})`;
      const s = p.s * dpr * (1 + glow * 1.2); ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
    }
    if (front > 0 && front < 1.1) { // anneau lumineux du front de balayage
      ctx.strokeStyle = `rgba(127,212,255,${0.5 * (1 - front / 1.1)})`; ctx.lineWidth = 2 * dpr;
      ctx.beginPath(); ctx.ellipse(w / 2, h * 0.5, front * w * 0.55, front * h * 0.3, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (now - t0 > HOLD) return close();
    raf = requestAnimationFrame(frame);
  };
  if (still) { setTimeout(close, 900); return; }
  raf = requestAnimationFrame(frame);
}
