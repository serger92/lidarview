// Paysage et parcelles : exposition au vent, types de surface et rugosité, canopée, statistiques par parcelle cadastrale (IGN).
import { PathLayer } from 'deck.gl';
import { $, esc } from './util.js';
import { state, hooks } from './state.js';
import { ramp, gradientCss } from './colors.js';
import { fmtM, fmtArea } from './units.js';
import { groundZ } from './ground.js';
import { pointInRing } from './geom.js';
import { pickPoint, tapGuard } from './measure.js';
import { focusView } from './render.js';
import { cardinal } from './walk.js';
import { cellLayer, allCells } from './terrainxui.js';
import { cellGrid, windShelter, surfaceMap, canopyCover, canopyStats, parcelStats, SURF, SURF_COLOR, CANOPY_CLASSES } from './landscape.js';
import { PointCloudLayer } from 'deck.gl';

const WIND = [[-10, [215, 60, 50]], [0, [240, 235, 220]], [15, [40, 80, 200]]];
const ROUGH = [[0, [40, 50, 70]], [0.3, [200, 190, 120]], [1, [230, 90, 60]]];
const CH = [[2, [200, 235, 150]], [10, [50, 160, 70]], [25, [10, 70, 50]]];
const CC = [[0, [235, 225, 180]], [1, [20, 100, 50]]];
const WFS = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&OUTPUTFORMAT=application/json&SRSNAME=EPSG:2154&COUNT=5000&TYPENAMES=CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle&PROPERTYNAME=geom,section,numero,idu,nom_com,contenance';
const msg = (id, t) => { $(id).textContent = t; };
const pct = (v) => `${Math.round(100 * v)} %`;
const deg = (v) => (Number.isFinite(v) ? `${Math.round(v)}°` : '—'); // parcelle sans cellule de sol : pas de pente

let cache = { key: '', cg: null, sm: null }, L = {}, parcels = null, picked = -1;
function ensure() {
  const s = state.store, key = `${s.n}`;
  if (cache.key !== key) { const cg = cellGrid(s, 2); cache = { key, cg, sm: surfaceMap(cg) }; L = {}; if (parcels) for (const p of parcels) p.stats = null; }
  return cache;
}
const later = (fn) => setTimeout(() => { try { fn(); } catch (e) { console.warn(e); } hooks.refresh(); }, 30);
const needCloud = (id) => { if (state.store) return false; msg(id, 'Le nuage n\'est pas encore chargé.'); return true; };

// ---------- Vent ----------
function computeWind() {
  if (needCloud('wd-info')) return; msg('wd-info', 'Calcul…');
  later(() => {
    const { cg } = ensure(), obs = $('wd-obs').checked, az = +$('wd-dir').value, grid = obs ? cg : { ...cg, z: cg.gz }, S = windShelter(grid, az), rgb = [0, 0, 0];
    L.wind = cellLayer('wind', grid, allCells(grid).filter((k) => !Number.isNaN(S[k])), (k) => { ramp(WIND, S[k], rgb, 0); return [rgb[0], rgb[1], rgb[2]]; });
    let ex = 0, sh = 0, n = 0; for (const v of S) { if (Number.isNaN(v)) continue; n++; if (v <= -4) ex++; else if (v >= 8) sh++; }
    $('wd-legend').style.background = gradientCss(WIND.map(([v, c]) => [(v + 10) / 25, c]));
    msg('wd-info', `Vent d'${cardinal(az)} : ${pct(ex / n)} de la scène exposée, ${pct(sh / n)} abritée`);
  });
}

// ---------- Surfaces et rugosité ----------
function computeSurf() {
  if (needCloud('sf-info')) return; msg('sf-info', 'Calcul…');
  later(() => {
    const { cg, sm } = ensure(), mode = $('sf-mode').value, rgb = [0, 0, 0], cells = allCells(cg);
    L.surf = cellLayer('surf', cg, cells, (k) => (mode === 'type' ? SURF_COLOR[sm.type[k]] : Number.isNaN(sm.rough[k]) ? null : (ramp(ROUGH, sm.rough[k], rgb, 0), [rgb[0], rgb[1], rgb[2]])));
    const cnt = {}; let n = 0; for (const t of sm.type) if (t) { cnt[t] = (cnt[t] || 0) + 1; n++; }
    const a = cg.cell * cg.cell;
    $('sf-table').innerHTML = mode === 'type' ? Object.entries(cnt).sort((p, q) => q[1] - p[1]).map(([t, v]) => `<tr><td><i class="sw" style="background:rgb(${SURF_COLOR[t]})"></i>${SURF[t]}</td><td>${pct(v / n)}</td><td>${fmtArea(v * a)}</td></tr>`).join('') : '';
    $('sf-legend').style.background = mode === 'type' ? 'none' : gradientCss(ROUGH.map(([v, c]) => [v, c]));
    msg('sf-info', mode === 'type' ? `${Object.keys(cnt).length} types de surface` : 'Rugosité : 0 (lisse) à 1 m (très irrégulier)');
  });
}

// ---------- Canopée ----------
function computeCanopy() {
  if (needCloud('cn-info')) return; msg('cn-info', 'Calcul…');
  later(() => {
    const { cg } = ensure(), minH = +$('cn-min').value, mode = $('cn-mode').value, C = canopyCover(cg, minH), rgb = [0, 0, 0], st = canopyStats(cg, minH);
    L.canopy = cellLayer('canopy', cg, allCells(cg), (k) => {
      if (mode === 'cover') { if (Number.isNaN(C[k]) || cg.veg[k] < minH) return null; ramp(CC, C[k], rgb, 0); } else { if (cg.veg[k] < minH) return null; ramp(CH, cg.veg[k], rgb, 0); }
      return [rgb[0], rgb[1], rgb[2]];
    });
    $('cn-legend').style.background = gradientCss((mode === 'cover' ? CC : CH.map(([v, c]) => [(v - 2) / 23, c])).map(([v, c]) => [v, c]));
    msg('cn-info', `Couverture ${pct(st.cover)} · hauteur moyenne ${fmtM(st.mean, 1)} · dominante ${fmtM(st.dominant, 0)} · ${fmtArea(st.canopyArea)} de canopée`);
    $('cn-table').innerHTML = CANOPY_CLASSES.map(([, , name], i) => `<tr><td>${name}</td><td>${pct(st.byClass[i] / Math.max(1, st.canopyArea))}</td><td>${fmtArea(st.byClass[i])}</td></tr>`).join('');
  });
}

// ---------- Parcelles ----------
async function loadParcels() {
  const s = state.store, boxes = state.tileBoxes.length ? state.tileBoxes : [state.tileBox];
  if (!s || !boxes[0]) { msg('pc-info', 'Le nuage n\'est pas encore chargé.'); return; }
  msg('pc-info', 'Chargement des parcelles…');
  const token = state.loadToken, seen = new Set(), out = [], [ox, oy] = s.origin;
  try {
    for (const [x0, y0, x1, y1] of boxes) {
      const r = await fetch(`${WFS}&CQL_FILTER=` + encodeURIComponent(`BBOX(geom,${x0},${y0},${x1},${y1},'EPSG:2154')`), { signal: AbortSignal.timeout(40000) });
      for (const f of (await r.json()).features) {
        if (seen.has(f.id)) continue; seen.add(f.id);
        const g = f.geometry, polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
        for (const p of polys) out.push({ ring: p[0].map(([x, y]) => [x - ox, y - oy]), ...f.properties });
      }
    }
  } catch (e) { console.warn(e); if (token === state.loadToken) msg('pc-info', 'Cadastre IGN indisponible.'); return; }
  if (token !== state.loadToken) return;
  parcels = out; picked = -1; renderParcels(); hooks.refresh();
}
const statsOf = (p) => (p.stats ??= (() => { const { cg, sm } = ensure(); return parcelStats(cg, sm, p.ring); })());
function renderParcels() {
  if (!parcels) return;
  msg('pc-info', `${parcels.length} parcelles · clique l'une d'elles dans la scène pour voir ses statistiques`);
  // au moins 200 m² dans la scène : on écarte les fragments en bordure
  const key = $('pc-sort').value, top = parcels.filter((p) => statsOf(p).cells >= 50).sort((a, b) => (statsOf(b)[key] || 0) - (statsOf(a)[key] || 0)).slice(0, 10);
  const val = (p) => { const s = statsOf(p); return key === 'canopy' ? pct(s.canopy) : key === 'slope' ? deg(s.slope) : fmtArea(key === 'buildingArea' ? s.buildingArea : s.area); };
  $('pc-table').innerHTML = top.map((p, i) => `<tr data-i="${i}"><td>${esc(p.section)} ${esc(p.numero)}</td><td>${fmtArea(statsOf(p).area)}</td><td>${val(p)}</td></tr>`).join('');
  for (const tr of $('pc-table').querySelectorAll('tr[data-i]')) tr.onclick = () => { picked = parcels.indexOf(top[+tr.dataset.i]); showCard(); const p = parcels[picked], c = p.ring[0]; focusView({ x: c[0], y: c[1], z: groundZ(state.ground, c[0], c[1]) }); hooks.refresh(); };
}
function showCard() {
  const p = parcels?.[picked]; if (!p) { $('pc-card').innerHTML = ''; return; }
  const s = statsOf(p), shares = Object.entries(s.share).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t, v]) => `${SURF[t]} ${pct(v)}`).join(' · ');
  $('pc-card').innerHTML = `<b>${esc(p.section)} ${esc(p.numero)}</b> · ${esc(p.nom_com)}<br>Surface ${fmtArea(s.area)} (cadastre ${fmtArea(p.contenance ?? s.area)})<br>Altitude ${fmtM(s.altitude + state.store.origin[2], 0)} · pente ${deg(s.slope)}${s.aspect == null ? '' : ' vers ' + cardinal(s.aspect)}<br>Densité ${s.density.toFixed(1)} points/m²<br>Canopée ${pct(s.canopy)}${s.canopy ? ` (moy. ${fmtM(s.canopyMean, 0)}, max ${fmtM(s.canopyMax, 0)})` : ''} · bâti ${fmtArea(s.buildingArea)}<br>${shares}`;
}

// ---------- Calques ----------
function layers(k) {
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], out = [];
  const pc = (D) => new PointCloudLayer({ id: D.id, data: D.data, pointSize: D.cell * 1.05, sizeUnits: 'common', material: false, modelMatrix: m });
  if ($('wd-on').checked && L.wind) out.push(pc(L.wind));
  if ($('sf-on').checked && L.surf) out.push(pc(L.surf));
  if ($('cn-on').checked && L.canopy) out.push(pc(L.canopy));
  if ($('pc-on').checked && parcels?.length) {
    const g = state.ground, path = (p) => p.ring.map(([x, y]) => [x, y, (g ? groundZ(g, x, y) : 0) + 1]);
    out.push(new PathLayer({ id: 'parcels', data: parcels, getPath: path, getColor: [255, 255, 255, 170], getWidth: 1.2, widthUnits: 'pixels', modelMatrix: m, parameters: { depthCompare: 'always' } }));
    if (parcels[picked]) out.push(new PathLayer({ id: 'parcel-sel', data: [parcels[picked]], getPath: path, getColor: [255, 210, 50, 255], getWidth: 3.5, widthUnits: 'pixels', modelMatrix: m, parameters: { depthCompare: 'always' } }));
  }
  return out;
}

export function resetLandscape() {
  cache = { key: '', cg: null, sm: null }; L = {}; parcels = null; picked = -1;
  for (const id of ['wd', 'sf', 'cn', 'pc']) { const c = $(id + '-on'); if (c) { c.checked = false; $(id + '-box').hidden = true; $(id + '-info').textContent = ''; } }
  for (const id of ['sf-table', 'cn-table', 'pc-table', 'pc-card']) if ($(id)) $(id).innerHTML = '';
}

export function initLandscape() {
  hooks.layerProviders.push(layers);
  const wire = (id, compute, ctl) => {
    $(id + '-on').onchange = () => { $(id + '-box').hidden = !$(id + '-on').checked; if ($(id + '-on').checked) compute(); else hooks.refresh(); };
    for (const c of ctl) $(c).onchange = () => $(id + '-on').checked && compute();
  };
  wire('wd', computeWind, ['wd-dir', 'wd-obs']); wire('sf', computeSurf, ['sf-mode']); wire('cn', computeCanopy, ['cn-mode', 'cn-min']);
  wire('pc', () => (parcels ? renderParcels() : loadParcels()), []);
  $('pc-sort').onchange = renderParcels;
  const tap = tapGuard($('viewer'));
  $('viewer').addEventListener('click', (e) => {
    if (!tap(e) || !$('pc-on').checked || !parcels) return; // un glissement (rotation de la vue) ne sélectionne pas de parcelle
    const p = pickPoint(e.clientX, e.clientY); if (!p) return;
    const i = parcels.findIndex((q) => pointInRing(p.x, p.y, q.ring)); if (i < 0) return;
    e.stopImmediatePropagation(); e.preventDefault(); picked = i; showCard(); hooks.refresh();
  }, true);
}
