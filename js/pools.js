// Piscines : détection indicative des bassins extérieurs de la scène chargée, par la couleur de l'orthophoto IGN puis un contrôle par le nuage LiDAR (voir poolscore.js).
// Seule l'emprise de la scène est envoyée à la Géoplateforme (requêtes WMS) ; rien n'est enregistré ni exporté.
import { PathLayer, TextLayer } from 'deck.gl';
import { $, esc, fmtLL } from './util.js';
import { state, hooks } from './state.js';
import { groundZ, slopeAt } from './ground.js';
import { toWgs } from './geo.js';
import { fmtArea, fmtM, prefs } from './units.js';
import { focusView } from './render.js';
import { photoUrl } from './ortho.js';
import { sensOf, maskChunk, closeMask, detectPools, tilePlan } from './poolscore.js';

const SORTS = { score: (a, b) => b.score - a.score || b.area - a.area, area: (a, b) => b.area - a.area };
const MAX_ROWS = 40, MAX_MARKS = 3000;
let pools = [], sort = 'score', sel = null, run = 0, abort = null, note = '', done = false;
const live = (my, token) => my === run && token === state.loadToken && !!state.store;
const info = (t) => { if ($('pool-info')) $('pool-info').textContent = t; };

// Emprise à photographier (Lambert-93) : celle des dalles, réduite au carré qui contient le nuage chargé
export function poolBox(tileBox, origin, radius) {
  const b = [origin[0] - radius, origin[1] - radius, origin[0] + radius, origin[1] + radius];
  if (!tileBox) return b;
  const c = [Math.max(b[0], tileBox[0]), Math.max(b[1], tileBox[1]), Math.min(b[2], tileBox[2]), Math.min(b[3], tileBox[3])];
  return c[2] - c[0] > 1 && c[3] - c[1] > 1 ? c : b;
}

// Un morceau d'orthophoto → pixels RVBA ; un second essai après une courte attente (le service refuse parfois une rafale)
async function fetchChunk(t, signal) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(photoUrl('now', t.box, t.w, t.h), { signal });
      if (!r.ok || !/image/.test(r.headers.get('content-type') || '')) throw new Error('HTTP ' + r.status);
      const bmp = await createImageBitmap(await r.blob());
      const cv = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(t.w, t.h) : Object.assign(document.createElement('canvas'), { width: t.w, height: t.h });
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bmp, 0, 0, t.w, t.h); bmp.close?.();
      return ctx.getImageData(0, 0, t.w, t.h).data;
    } catch (e) {
      if (signal.aborted || attempt >= 1) throw e;
      await new Promise((ok) => setTimeout(ok, 1500));
    }
  }
}

function render() {
  const s = state.store; if (!s || !$('pool-table')) return;
  const n = pools.length, total = pools.reduce((p, q) => p + q.area, 0), sure = pools.filter((p) => p.label === 'probable').length;
  if (done) info(n ? `Piscines détectées : ${n.toLocaleString('fr-FR')} (probables : ${sure}, possibles : ${n - sure}) · surface totale ${fmtArea(total)} · source : orthophoto IGN + LiDAR.${note}` : `Aucune piscine détectée avec ces réglages.${note}`);
  $('pool-note').hidden = !done;
  const top = [...pools].sort(SORTS[sort]).slice(0, MAX_ROWS);
  $('pool-table').innerHTML = n ? '<tr><th>#</th><th>Confiance</th><th>Surface</th><th>Dimensions</th></tr>' + top.map((p, i) => `<tr data-i="${i}"${p === sel ? ' class="pool-sel"' : ''} title="${esc(fmtLL(p.lat, p.lon))}"><td>${i + 1}</td><td><span class="pool-dot pool-${p.label}"></span>${p.score} % · ${p.label}</td><td>${fmtArea(p.area)}</td><td>${fmtM(p.len, 1)} × ${fmtM(p.wid, 1)}</td></tr>`).join('') : '';
  for (const tr of $('pool-table').querySelectorAll('tr[data-i]')) tr.onclick = () => { sel = top[+tr.dataset.i]; focusView(sel); render(); hooks.refresh(); };
  const L = sel?.lidar;
  $('pool-sel').textContent = sel ? `Bassin choisi : ${fmtLL(sel.lat, sel.lon)} · altitude ${fmtM(sel.z + s.origin[2], 0)}` + (L && L.nIn + L.nRing >= 6 ? ` · ${L.nIn} points LiDAR dans l'emprise${L.nWat ? `, dont ${L.nWat} classés eau` : ''}` : ' · non contrôlé par le LiDAR') : '';
}

async function go() {
  const s = state.store, g = state.ground;
  if (!s) { info('Charge d\'abord une scène.'); return; }
  if (!g) { info('Le sol n\'est pas encore estimé : attends la fin du chargement.'); return; }
  abort?.abort(); abort = new AbortController();
  const my = ++run, token = state.loadToken, signal = abort.signal, sens = $('pool-sens').value, [ox, oy] = s.origin;
  const box = poolBox(state.tileBox, s.origin, s.radius), plan = tilePlan(box), t = sensOf(sens);
  pools = []; sel = null; done = false; note = ''; render(); hooks.render();
  $('pool-go').disabled = true;
  let mask, ctx;
  try { mask = new Uint8Array(plan.W * plan.H); ctx = new Uint8Array(plan.W * plan.H); } catch { $('pool-go').disabled = false; info('Scène trop étendue pour cette analyse : charge moins de dalles.'); return; }
  let got = 0, failed = 0, next = 0;
  const step = () => info(`Orthophoto IGN : ${got + failed} / ${plan.tiles.length} morceaux…`);
  step();
  const worker = async () => {
    while (next < plan.tiles.length && live(my, token)) {
      const tile = plan.tiles[next++];
      try { const data = await fetchChunk(tile, signal); if (!live(my, token)) return; maskChunk(data, tile.w, tile.h, t, mask, plan.W, tile.ox, tile.oy, ctx); got++; } catch (e) { if (signal.aborted) return; console.warn(e); failed++; }
      step();
    }
  };
  await Promise.all([worker(), worker()]); // deux requêtes à la fois : le service WMS reste disponible pour le reste de l'application
  if (my === run) $('pool-go').disabled = false; // même si la scène a changé : le bouton ne reste jamais bloqué
  if (!live(my, token)) return; // autre scène chargée, analyse relancée ou remise à zéro
  if (!got) { info('L\'orthophoto IGN ne répond pas : réessaie dans un instant.'); return; }
  info('Calcul…');
  setTimeout(() => {
    if (!live(my, token)) return;
    closeMask(mask, plan.W, plan.H);
    const list = detectPools(mask, plan.W, plan.H, { x0: box[0] - ox, y1: box[3] - oy, res: plan.res }, s, (x, y) => groundZ(g, x, y), { sens, slope: (x, y) => slopeAt(g, x, y), minArea: +$('pool-min').value, ctx });
    for (const p of list) { const [lon, lat] = toWgs.forward([p.x + ox, p.y + oy]); p.lat = lat; p.lon = lon; } // proj4 : [longitude, latitude]
    pools = list.slice(0, MAX_MARKS); done = true;
    note = (failed ? ` ${failed} morceaux d'orthophoto sur ${plan.tiles.length} n'ont pas répondu : zone incomplète.` : '') + (plan.res > 0.3 ? ` Scène étendue : photo analysée à ${plan.res.toFixed(2).replace('.', ',')} m par pixel, les petits bassins échappent.` : '');
    render(); hooks.render();
  }, 30);
}

function layers(k) {
  if (!pools.length || !$('pool-show')?.checked) return [];
  const si = pools.indexOf(sel), m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], noDepth = { depthCompare: 'always', depthWriteEnabled: false };
  return [
    new PathLayer({ id: 'pools', data: pools, getPath: (p) => p.ring.map(([x, y]) => [x, y, p.z + 0.3]), getColor: (p) => (p === sel ? [255, 255, 255, 255] : p.label === 'probable' ? [0, 229, 255, 255] : [0, 229, 255, 140]), getWidth: (p) => (p === sel ? 4 : 2.5), widthUnits: 'pixels', jointRounded: true, modelMatrix: m, updateTriggers: { getColor: si, getWidth: si }, parameters: noDepth }),
    new TextLayer({ id: 'pools-text', data: pools, getPosition: (p) => [p.x, p.y, p.z + 0.3], getText: (p) => fmtArea(p.area), updateTriggers: { getText: prefs.length }, getSize: 12, sizeUnits: 'pixels', getColor: [255, 255, 255], background: true, getBackgroundColor: [0, 96, 110, 215], backgroundPadding: [5, 2],
      fontFamily: 'system-ui, sans-serif', fontWeight: 600, characterSet: 'auto', modelMatrix: m, parameters: noDepth }),
  ];
}

export function resetPools() {
  run++; abort?.abort(); abort = null; pools = []; sel = null; done = false; note = '';
  if ($('pool-info')) { $('pool-info').textContent = ''; $('pool-table').innerHTML = ''; $('pool-sel').textContent = ''; $('pool-note').hidden = true; $('pool-go').disabled = false; }
}
export function initPools() {
  hooks.layerProviders.push(layers);
  if (!$('pool-go')) return;
  $('pool-go').onclick = go;
  $('pool-show').onchange = () => hooks.refresh();
  $('pool-sort').onchange = () => { sort = $('pool-sort').value; render(); };
  $('pool-sens').onchange = $('pool-min').onchange = () => { if (done) go(); }; // les seuils changent le masque : l'analyse est refaite
}
