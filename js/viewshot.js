// Capture de la vue 3D en image PNG : le nuage tel qu'on le voit, avec échelle, flèche du nord et légende incrustées.
import { $, status, download, stamp } from './util.js';
import { state } from './state.js';
import { scaleFor } from './scalebar.js';
import { prefs } from './units.js';
import { classInfo, isSafePalette } from './util.js';
import { tr } from './i18n.js';
import { adv } from './adv.js';
import { toneFilter } from './adv3d.js';
import { rampOf, heightRange } from './adv.js';

// Contenu de la légende de l'image selon le mode de couleur : classes présentes (les plus nombreuses d'abord) ou rampe continue
export function legendSpec(mode, store, shown, hidden = new Set(), max = 8) {
  if (!store) return { kind: 'none', title: '' };
  const R = rampOf(mode, isSafePalette());
  if (R) {
    const oz = store.origin[2], last = R.stops[R.stops.length - 1][0];
    const hr = heightRange(store), [lo, hi] = mode === 'height' ? [Math.round(oz + hr[0]), Math.round(oz + hr[1])] : [0, last];
    return { kind: 'ramp', title: R.title, stops: R.stops, lo: `${lo} ${R.unit}`, hi: `${hi}${mode === 'height' ? '' : '+'} ${R.unit}` };
  }
  if (mode !== 'class') return { kind: 'none', title: { rgb: 'Couleurs du LiDAR', ortho: 'Orthophoto IGN', intensity: 'Intensité' }[mode] || '' };
  const count = new Map(), step = Math.max(1, Math.floor(shown.m / 200000));
  for (let k = 0; k < shown.m; k += step) { const c = store.cls[shown.idx[k]]; if (!hidden.has(c)) count.set(c, (count.get(c) || 0) + 1); }
  const items = [...count].sort((a, b) => b[1] - a[1]).slice(0, max).map(([c]) => ({ name: classInfo(c)[0], color: classInfo(c)[1] }));
  return { kind: 'classes', title: 'Classification', items };
}


// Légende de l'image : « <dalle> · cap 40° · inclinaison 55° · © IGN LiDAR HD »
export function shotCaption({ tile, heading = 0, tilt = 55 } = {}) {
  const cap = ((Math.round(-heading) % 360) + 360) % 360;
  return [tile, `cap ${cap}°`, `inclinaison ${Math.round(tilt)}°`, '© IGN LiDAR HD'].filter(Boolean).join(' · ');
}

function drawLegend(ctx, spec, title, fs) {
  title = tr(title); // (le titre composé « <titre> — <légende> » est traduit par morceaux ci-dessous)
  const rows = spec.kind === 'classes' ? spec.items.length : spec.kind === 'ramp' ? 2 : 0;
  const w = Math.max(fs * 11, ctx.measureText(title).width + fs * 2), h = fs * (3.4 + rows * 1.25);
  ctx.fillStyle = 'rgba(0,0,0,.62)'; ctx.fillRect(fs / 2, fs / 2, w, h);
  ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.round(fs * 1.1)}px system-ui, sans-serif`; ctx.fillText(title, fs, fs * 1.9);
  ctx.font = `${fs}px system-ui, sans-serif`;
  let y = fs * 3.4;
  if (spec.kind === 'classes') for (const it of spec.items) { ctx.fillStyle = `rgb(${it.color})`; ctx.fillRect(fs, y - fs * 0.85, fs, fs); ctx.fillStyle = '#fff'; ctx.fillText(tr(it.name), fs * 2.5, y); y += fs * 1.25; }
  else if (spec.kind === 'ramp') {
    const bw = w - fs * 2, grad = ctx.createLinearGradient(fs, 0, fs + bw, 0), a = spec.stops[0][0], b = spec.stops[spec.stops.length - 1][0];
    for (const [p, c] of spec.stops) grad.addColorStop((p - a) / (b - a), `rgb(${c})`);
    ctx.fillStyle = grad; ctx.fillRect(fs, y - fs * 0.85, bw, fs);
    y += fs * 1.25; ctx.fillStyle = '#fff'; ctx.fillText(spec.lo, fs, y); ctx.textAlign = 'right'; ctx.fillText(spec.hi, fs + bw, y); ctx.textAlign = 'start';
  }
}

function drawOverlays(ctx, W, H, vs, ratio, caption, legend, title) {
  const fs = Math.max(12, Math.round(H / 55)), pad = fs / 2;
  ctx.font = `${fs}px system-ui, sans-serif`;
  if (legend && (legend.kind !== 'none' || legend.title)) drawLegend(ctx, legend, title ? `${title} — ${tr(legend.title)}` : legend.title, fs);
  else if (title) { ctx.fillStyle = 'rgba(0,0,0,.62)'; ctx.fillRect(pad, pad, ctx.measureText(title).width + fs * 1.5, fs * 2); ctx.fillStyle = '#fff'; ctx.fillText(title, fs, fs * 1.75); }
  // légende en bas à gauche
  ctx.font = `${fs}px system-ui, sans-serif`;
  const tw = ctx.measureText(caption).width;
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(pad, H - fs * 2.3, tw + fs, fs * 1.9);
  ctx.fillStyle = '#fff'; ctx.fillText(caption, fs, H - fs * 1.15);
  // échelle en bas à droite
  const { px, label } = scaleFor(2 ** vs.zoom, prefs.length), w = px * ratio, sx = W - w - fs * 2, sy = H - fs * 1.6;
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(sx - fs, sy - fs * 1.7, w + fs * 2, fs * 2.6);
  ctx.strokeStyle = ctx.fillStyle = '#fff'; ctx.lineWidth = Math.max(2, fs / 6);
  ctx.beginPath(); ctx.moveTo(sx, sy - fs / 3); ctx.lineTo(sx, sy); ctx.lineTo(sx + w, sy); ctx.lineTo(sx + w, sy - fs / 3); ctx.stroke();
  ctx.textAlign = 'center'; ctx.fillText(label, sx + w / 2, sy - fs * 0.6); ctx.textAlign = 'start';
  // flèche du nord en haut à droite
  const r = fs * 2.2, cx = W - r - fs, cy = r + fs, a = (-(vs.rotationOrbit || 0) * Math.PI) / 180;
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
  ctx.fillStyle = '#e5534b'; ctx.beginPath(); ctx.moveTo(0, -r * 0.8); ctx.lineTo(r * 0.3, r * 0.2); ctx.lineTo(0, 0); ctx.lineTo(-r * 0.3, r * 0.2); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.round(fs * 0.9)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.fillText('N', 0, -r * 0.88 + fs * 0.2);
  ctx.restore();
}

export async function captureView() {
  const deck = state.deck, vs = deck?.viewManager?.getViewState?.();
  if (!deck?.canvas || !vs || $('viewer').hidden) { status('Aucune vue 3D à capturer.'); return; }
  captureNow(deck, vs);
}

function captureNow(deck, vs) {
  const src = deck.canvas;
  deck.redraw('capture'); // rendu complet juste avant la lecture : le tampon n\'est valide qu\'à ce moment-là
  const out = document.createElement('canvas');
  const K = adv.shotScale || 1; // ×2 / ×4 : image agrandie (rééchantillonnée) ; le texte, la légende et l'échelle sont redessinés à la taille finale
  out.width = src.width * K; out.height = src.height * K;
  const ctx = out.getContext('2d');
  const cs = getComputedStyle(document.documentElement), sky = ctx.createLinearGradient(0, 0, 0, out.height); // le ciel (fond CSS de la vue) n'est pas dans le canvas WebGL
  sky.addColorStop(0, cs.getPropertyValue('--sky-top').trim() || '#0a0e1a'); sky.addColorStop(0.7, cs.getPropertyValue('--sky-bottom').trim() || '#1b2334');
  if (!(adv.shotTransp || adv.bg === 'transparent')) { ctx.fillStyle = sky; ctx.fillRect(0, 0, out.width, out.height); } // fond transparent : le canvas WebGL seul
  if (src.style.filter) ctx.filter = toneFilter();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, out.width, out.height);
  ctx.filter = 'none';
  const S = state.session, tile = S ? (S.tiles.size > 1 ? `${S.tiles.size} dalles` : S.label) : undefined;
  drawOverlays(ctx, out.width, out.height, vs, out.width / (src.clientWidth || out.width), shotCaption({ tile, heading: vs.rotationOrbit ? -vs.rotationOrbit : 0, tilt: vs.rotationX }), legendSpec($('color').value, state.store, state.shown, state.hidden), ($('shot-title')?.value || '').trim());
  out.toBlob((b) => {
    if (!b) { status('Capture impossible : le navigateur a refusé de produire l\'image.'); return; }
    download(`lidarhd_vue3d_${stamp()}.png`, [b], 'image/png');
    status('Vue 3D enregistrée en PNG.');
  }, 'image/png');
}

export function initViewShot() { $('btn-shot').onclick = captureView; }
