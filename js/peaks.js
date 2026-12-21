// Sommets, cols et volcans autour de la scène (OpenStreetMap / Overpass) : le plus proche, étiquettes 3D, table d'orientation et panorama à 360°.
import { TextLayer } from 'deck.gl';
import { $ } from './util.js';
import { tr } from './i18n.js';
import { state, hooks } from './state.js';
import { toWgs, toL93 } from './geo.js';
import { groundZ } from './ground.js';
import { fmtM } from './units.js';
import { cardinal, lookAt, walkPosition } from './walk.js';
import { pickPoint } from './measure.js';
import { getView } from './render.js';

const OVERPASS = ['https://overpass.openstreetmap.fr/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter'];
const R_EARTH = 6371000, REFRACTION = 0.13;

// ---------- Calculs purs ----------
// Altitude (m) d'une étiquette OSM « ele » : « 1234 », « 1 234,5 m »… ; null si absente ou illisible
export function parseEle(s) {
  if (s == null) return null;
  const m = String(s).replace(',', '.').replace(/\s/g, '').match(/^-?\d+(\.\d+)?/);
  return m ? +m[0] : null;
}
export function parseOverpass(json) {
  return (json.elements || []).filter((e) => e.lat != null && e.tags?.name).map((e) => ({ name: e.tags.name, ele: parseEle(e.tags.ele), kind: e.tags.natural, lat: e.lat, lon: e.lon }));
}
// Vue d'un sommet depuis un observateur (coordonnées Lambert-93 + altitude) : distance, cap, hauteur apparente (courbure et réfraction comprises)
export function peakView(obs, p) {
  const dx = p.x - obs.x, dy = p.y - obs.y, dist = Math.hypot(dx, dy);
  const az = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
  const dz = (p.ele ?? obs.z) - obs.z, drop = ((1 - REFRACTION) * dist * dist) / (2 * R_EARTH);
  return { dist, az, dz, ang: dist > 0 ? (Math.atan2(dz - drop, dist) * 180) / Math.PI : 90 };
}
// Sommets triés par distance, dans un rayon de maxKm
export function nearby(list, obs, maxKm) {
  return list.map((p) => ({ ...p, ...peakView(obs, p) })).filter((p) => p.dist > 1 && p.dist <= maxKm * 1000).sort((a, b) => a.dist - b.dist);
}
// Sommets (déjà triés par distance) dont le cap est à moins de `half` degrés du cap `heading` ; rel = écart signé en degrés (négatif : à gauche)
export function inSector(near, heading, half) {
  const out = [];
  for (const p of near) { const rel = ((p.az - heading + 540) % 360) - 180; if (Math.abs(rel) <= half) out.push({ ...p, rel }); }
  return out;
}
// Sommets chargés autour de l'observateur courant (position de marche, point choisi ou cible de la vue)
export function peaksAround(maxKm = 40) { const o = observer(); return o && list.length ? nearby(list, o, maxKm) : []; }

// Ligne d'horizon du relief déjà chargé : angle max (°) par secteur d'azimut de 1°
export function skyline(pos, n, obs, bins = 360, minD = 40) {
  const t = new Float32Array(bins).fill(-1e9);
  for (let i = 0; i < n; i++) {
    const dx = pos[3 * i] - obs.x, dy = pos[3 * i + 1] - obs.y, d = Math.hypot(dx, dy);
    if (d < minD) continue; // les arbres et murs tout proches cacheraient l'horizon réel
    const b = Math.floor((((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360) * (bins / 360)) % bins, r = (pos[3 * i + 2] - obs.z) / d;
    if (r > t[b]) t[b] = r;
  }
  return Array.from(t, (r) => (r < -1e8 ? null : (Math.atan(r) * 180) / Math.PI));
}

// ---------- Données ----------
let list = [], status = '', obsPick = null, near = [], range = 20, labels = false, panoOn = false, raf = 0;
const cache = new Map();

async function overpass(q) {
  for (const u of OVERPASS) {
    try { const r = await fetch(u, { method: 'POST', body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(20000) }); if (r.ok) return JSON.parse(await r.text()); } catch { /* serveur saturé, réponse d'erreur en HTML : miroir suivant */ }
  }
  throw new Error('overpass');
}

export async function loadPeaks() {
  const s = state.store;
  if (!s) return;
  const [lon, lat] = toWgs.forward([s.origin[0], s.origin[1]]);
  const key = `${lat.toFixed(1)},${lon.toFixed(1)}`;
  if (cache.has(key)) { list = cache.get(key); refresh(); return; }
  $('pk-info').textContent = 'Recherche des sommets…'; $('pk-load').disabled = true;
  const dLat = 0.3, dLon = 0.42, b = `${lat - dLat},${lon - dLon},${lat + dLat},${lon + dLon}`;
  try {
    const j = await overpass(`[out:json][timeout:25];node["natural"~"^(peak|saddle|volcano)$"]["name"](${b});out body 800;`);
    list = parseOverpass(j).map((p) => { const [x, y] = toL93.forward([p.lon, p.lat]); return { ...p, x, y }; });
    cache.set(key, list);
  } catch { list = []; $('pk-info').textContent = 'OSM non disponible (Overpass saturé ?) — réessaie plus tard'; $('pk-load').disabled = false; return; }
  $('pk-load').disabled = false;
  refresh();
}

// Observateur : point choisi, sinon position de marche, sinon cible de la vue (au sol + 1,70 m)
export function observer() {
  const s = state.store;
  if (!s) return null;
  const [ox, oy, oz] = s.origin, w = walkPosition();
  const p = obsPick || w || (() => { const t = getView().target || [0, 0, 0]; return { x: t[0], y: t[1] }; })();
  const z = w && !obsPick ? w.z : (state.ground ? groundZ(state.ground, p.x, p.y) : 0) + 1.7;
  return { x: p.x + ox, y: p.y + oy, z: z + oz, rx: p.x, ry: p.y };
}

function refresh() {
  const o = observer();
  if (!o || !list.length) { if (o && $('pk-info') && status !== '') $('pk-info').textContent = status; draw(); return; }
  near = nearby(list, o, range);
  const n0 = near[0];
  $('pk-info').textContent = n0 ? `${list.length} noms trouvés autour de la scène` : 'Aucun sommet dans ce rayon.';
  $('pk-near').textContent = n0 ? `${n0.name} · ${n0.ele != null ? fmtM(n0.ele, 0) : '—'} · ${(n0.dist / 1000).toFixed(1)} km · ${Math.round(n0.az)}° ${cardinal(n0.az)}` : '';
  const top = near.slice(0, 12);
  $('pk-table').innerHTML = top.map((p, i) => `<tr data-i="${i}"><td>${esc(p.name)}</td><td>${p.ele != null ? fmtM(p.ele, 0) : '—'}</td><td>${(p.dist / 1000).toFixed(1)} km</td><td>${Math.round(p.az)}° ${cardinal(p.az)}</td></tr>`).join('');
  for (const tr of $('pk-table').querySelectorAll('tr')) tr.onclick = () => lookAt(top[+tr.dataset.i].az);
  hooks.refresh();
  draw();
}
const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- Étiquettes 3D ----------
function labelLayers(k) {
  const s = state.store;
  if (!labels || !s || !list.length) return [];
  const [ox, oy, oz] = s.origin, lim = s.radius * 1.3;
  const data = list.filter((p) => p.ele != null && Math.abs(p.x - ox) < lim && Math.abs(p.y - oy) < lim).map((p) => ({ name: `${p.name} · ${Math.round(p.ele)} m`, pos: [p.x - ox, p.y - oy, p.ele - oz] }));
  if (!data.length) return [];
  return [new TextLayer({
    id: 'peak-labels', data, getPosition: (d) => d.pos, getText: (d) => d.name, getSize: 14, sizeUnits: 'pixels', getColor: [255, 255, 255, 255],
    background: true, getBackgroundColor: [20, 24, 32, 200], backgroundPadding: [4, 2], getPixelOffset: [0, -10], fontFamily: 'system-ui, sans-serif',
    modelMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], parameters: { depthCompare: 'always' },
  })];
}

// ---------- Panorama ----------
let pano = null;
function draw() {
  if (!panoOn || !pano || pano.hidden) return;
  const o = observer(), s = state.store;
  if (!o || !s) return;
  const W = (pano.width = pano.clientWidth), H = (pano.height = pano.clientHeight), g = pano.getContext('2d');
  const heading = getView().rotationOrbit ?? 0, xOf = (az) => ((((az - heading + 540) % 360) / 360) * W);
  const sky = skyline(s.pos, s.n, { x: o.rx, y: o.ry, z: o.z - s.origin[2] });
  const angs = near.filter((p) => p.ele != null).map((p) => p.ang);
  const top = Math.max(8, ...angs) * 1.2, bot = -3, yOf = (a) => H - 14 - ((a - bot) / (top - bot)) * (H - 40);
  const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, 'rgba(20,34,58,.86)'); grd.addColorStop(1, 'rgba(70,100,140,.82)');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  // relief chargé : silhouette sombre
  g.fillStyle = 'rgba(10,14,20,.9)'; g.beginPath(); g.moveTo(0, H);
  for (let x = 0; x <= W; x += 2) { const az = (heading - 180 + (x / W) * 360 + 360) % 360, a = sky[Math.floor(az) % 360]; g.lineTo(x, a == null ? H - 14 : Math.max(yOf(top), yOf(a))); }
  g.lineTo(W, H); g.fill();
  // graduations des points cardinaux
  g.font = '12px system-ui'; g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,.75)';
  for (let az = 0; az < 360; az += 45) { const x = xOf(az); g.fillRect(x, H - 10, 1, 6); g.fillText(cardinal(az), x, H - 1); }
  g.strokeStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.setLineDash([4, 4]); g.stroke(); g.setLineDash([]);
  // sommets : on place les plus hauts d'abord, sans chevauchement
  const placed = [];
  g.textAlign = 'left'; g.font = '12px system-ui';
  for (const p of near.filter((q) => q.ele != null).sort((a, b) => b.ang - a.ang)) {
    const x = xOf(p.az), y = yOf(p.ang);
    if (placed.length >= 18 || placed.some((q) => Math.abs(q - x) < 24)) continue;
    placed.push(x);
    const hidden = (() => { const a = sky[Math.round(p.az) % 360]; return a != null && a > p.ang; })();
    g.fillStyle = hidden ? 'rgba(255,255,255,.35)' : '#ffd479';
    g.beginPath(); g.moveTo(x, y); g.lineTo(x - 4, y + 7); g.lineTo(x + 4, y + 7); g.fill();
    g.save(); g.translate(x + 2, y - 4); g.rotate(-Math.PI / 3); g.fillText(`${p.name} ${Math.round(p.ele)}`, 0, 0); g.restore();
  }
  pano.__hit = near;
}
const schedule = () => { if (panoOn && !raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };

export function resetPeaks() { obsPick = null; near = []; $('pk-table') && ($('pk-table').innerHTML = ''); }

export function initPeaks() {
  pano = document.createElement('canvas'); pano.id = 'pano'; pano.hidden = true; pano.setAttribute('role', 'img'); pano.setAttribute('aria-label', tr('Panorama à 360° des sommets autour de la vue')); document.body.append(pano);
  $('pk-load').onclick = loadPeaks;
  $('pk-range').onchange = () => { range = +$('pk-range').value; refresh(); };
  $('pk-labels').onchange = () => { labels = $('pk-labels').checked; hooks.refresh(); };
  $('pk-pano').onchange = () => { panoOn = $('pk-pano').checked; pano.hidden = !panoOn; document.body.classList.toggle('pano-on', panoOn); if (panoOn && !list.length) loadPeaks(); else refresh(); };
  $('pk-pick').onclick = () => {
    $('pk-info').textContent = 'Clique un point du nuage comme point d\'observation.';
    const h = (e) => { const p = pickPoint(e.clientX, e.clientY); if (!p) return; e.stopImmediatePropagation(); e.preventDefault(); $('viewer').removeEventListener('click', h, true); obsPick = { x: p.x, y: p.y }; refresh(); };
    $('viewer').addEventListener('click', h, true);
  };
  $('pk-reset').onclick = () => { obsPick = null; refresh(); };
  hooks.layerProviders.push(labelLayers);
  hooks.viewListeners.push(schedule);
  pano.addEventListener('click', (e) => {
    const r = pano.getBoundingClientRect(), W = r.width, heading = getView().rotationOrbit ?? 0;
    lookAt((heading - 180 + ((e.clientX - r.left) / W) * 360 + 720) % 360);
  });
}
