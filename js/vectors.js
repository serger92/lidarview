// Tracés (routes, chemins, eau, voies ferrées) et bâtiments, posés sur le sol du nuage.
// Sources : IGN BD TOPO (WFS, par défaut) ou OpenStreetMap (Overpass).
import { PathLayer, PolygonLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { toWgs, toL93 } from './geo.js';
import { groundZ } from './ground.js';
import { pointInRing, ringBox } from './geom.js';

const OVERPASS = ['https://overpass.openstreetmap.fr/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const PATHLIKE = new Set(['path', 'footway', 'track', 'bridleway', 'cycleway', 'steps', 'pedestrian']);
const IGN_PATH_NATURE = new Set(['Sentier', 'Chemin', 'Route empierrée', 'Piste cyclable', 'Escalier']);
const STYLE = { path: [255, 160, 40], road: [255, 255, 255], water: [70, 150, 255], rail: [220, 120, 220] };
const WFS = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&OUTPUTFORMAT=application/json&SRSNAME=EPSG:2154&COUNT=5000';

let ways = null; // [{ kind, name, pts: [[x, y]] en Lambert-93 }]
let paths = []; // prêts pour deck.gl : coordonnées relatives, altitude du sol
let buildingsRaw = null; // [{ ring: [[x, y]], h }]
let buildings = [];

export function resetVectors() {
  ways = null; paths = []; buildingsRaw = null; buildingsPromise = null; buildings = [];
  $('osm-status').textContent = '';
  $('osm-buildings').checked = false;
}

// ---------- Récupération ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function wfs(layer, props, box, signal) {
  const [x0, y0, x1, y1] = box;
  const u = `${WFS}&TYPENAMES=${layer}&PROPERTYNAME=${props}&CQL_FILTER=` + encodeURIComponent(`BBOX(geometrie,${x0},${y0},${x1},${y1},'EPSG:2154')`);
  for (let a = 0; a < 3; a++) {
    try { const r = await fetch(u, { signal }); return (await r.json()).features; } catch (e) { if (a === 2) throw e; await sleep(500); }
  }
}

// une requête par dalle (le WFS plafonne le nombre d'objets), 4 dalles à la fois
async function perTile(boxes, fn) {
  const out = [];
  for (let i = 0; i < boxes.length; i += 4) out.push(...(await Promise.all(boxes.slice(i, i + 4).map(fn))).flat());
  return out;
}

async function fetchIgnWays(box) {
  const signal = AbortSignal.timeout(40000);
  const [roads, rail, water] = await Promise.all([
    wfs('BDTOPO_V3:troncon_de_route', 'geometrie,nature,nom_voie_ban_gauche,nom_voie_ban_droite,nom_collaboratif_gauche', box, signal),
    wfs('BDTOPO_V3:troncon_de_voie_ferree', 'geometrie', box, signal),
    wfs('BDTOPO_V3:cours_d_eau', 'geometrie', box, signal),
  ]);
  const out = [];
  const add = (f, kind) => {
    const g = f.geometry, pr = f.properties || {};
    const name = pr.nom_voie_ban_gauche || pr.nom_voie_ban_droite || pr.nom_collaboratif_gauche || null; // nom de la voie (BAN, sinon nom collaboratif)
    const parts = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const p of parts) if (p.length > 1) out.push({ kind, name, pts: p.map((c) => [c[0], c[1]]) });
  };
  roads.forEach((f) => add(f, IGN_PATH_NATURE.has(f.properties.nature) ? 'path' : 'road'));
  rail.forEach((f) => add(f, 'rail'));
  water.forEach((f) => add(f, 'water'));
  return out;
}

async function fetchOsmWays(box) {
  const c = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].map(toWgs.forward);
  const [w, e] = [Math.min(...c.map((p) => p[0])), Math.max(...c.map((p) => p[0]))];
  const [so, n] = [Math.min(...c.map((p) => p[1])), Math.max(...c.map((p) => p[1]))];
  const bb = `${so},${w},${n},${e}`;
  const q = `[out:json][timeout:40];(way["highway"](${bb});way["waterway"](${bb});way["railway"](${bb}););out geom;`;
  for (const ep of OVERPASS) {
    try {
      const r = await fetch(ep, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return (await r.json()).elements
        .filter((el) => el.type === 'way' && el.geometry?.length > 1)
        .map((el) => ({
          kind: el.tags.highway ? (PATHLIKE.has(el.tags.highway) ? 'path' : 'road') : el.tags.waterway ? 'water' : 'rail',
          name: el.tags.name || null,
          pts: el.geometry.map((p) => toL93.forward([p.lon, p.lat])),
        }));
    } catch { /* serveur suivant */ }
  }
  return null;
}

async function fetchBuildings(boxes) {
  const seen = new Set(), out = [];
  const feats = await perTile(boxes, (b) => wfs('BDTOPO_V3:batiment', 'geometrie,hauteur,usage_1,nombre_d_etages,nombre_de_logements', b, AbortSignal.timeout(40000)));
  for (const f of feats) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    const g = f.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const p of polys) out.push({ ring: p[0].map((c) => [c[0], c[1]]), h: f.properties.hauteur, usage: f.properties.usage_1 || null, etages: f.properties.nombre_d_etages ?? null, logements: f.properties.nombre_de_logements ?? null });
  }
  return out;
}

// ---------- Chargement ----------
export async function loadVectors() {
  ways = null; paths = [];
  const { tileBox, tileBoxes, store } = state;
  if (!tileBox || !store) return;
  const token = state.loadToken, src = $('vec-source').value;
  $('osm-status').textContent = 'Chargement des tracés…';
  const [x0, y0, x1, y1] = tileBox;
  let res = null;
  try { res = src === 'ign' ? await perTile(tileBoxes, fetchIgnWays) : await fetchOsmWays(tileBox); } catch (err) { console.warn(err); }
  if (token !== state.loadToken) return;
  if (!res) { $('osm-status').textContent = src === 'ign' ? 'BD TOPO indisponible' : 'OSM indisponible (Overpass saturé ?) — essaie IGN'; return; }
  ways = res.filter((w) => w.pts.some((p) => p[0] >= x0 - 20 && p[0] <= x1 + 20 && p[1] >= y0 - 20 && p[1] <= y1 + 20)); // uniquement ceux qui touchent la zone
  rebuildVectors();
  hooks.refresh();
  $('osm-status').textContent = `${src === 'ign' ? 'IGN BD TOPO' : 'OSM © contributeurs'} : ${ways.length} tracés`;
}

let buildingsPromise = null;
// Emprises et hauteurs BD TOPO des dalles chargées (une seule requête, partagée entre l'affichage 3D et la sélection d'un bâtiment)
export function ensureBuildings() {
  if (buildingsRaw) return Promise.resolve(buildingsRaw);
  if (!state.store) return Promise.resolve(null);
  const token = state.loadToken;
  buildingsPromise ??= fetchBuildings(state.tileBoxes.length ? state.tileBoxes : [state.tileBox])
    .then((r) => { if (token === state.loadToken) buildingsRaw = r; return r; })
    .catch((e) => { console.warn(e); return null; })
    .finally(() => { buildingsPromise = null; });
  return buildingsPromise;
}

// Bâtiment BD TOPO contenant le point (x, y) en Lambert-93 : { ring, h } ou null
export function buildingAt(x, y) {
  if (!buildingsRaw) return null;
  for (const b of buildingsRaw) {
    const bb = (b.bb ??= ringBox(b.ring));
    if (x >= bb[0] && x <= bb[2] && y >= bb[1] && y <= bb[3] && pointInRing(x, y, b.ring)) return b;
  }
  return null;
}

async function loadBuildings() {
  if (buildingsRaw || !state.store) return;
  const token = state.loadToken;
  $('osm-status').textContent = 'Chargement des bâtiments…';
  await ensureBuildings();
  if (token !== state.loadToken) return;
  if (!buildingsRaw) { $('osm-status').textContent = 'Bâtiments BD TOPO indisponibles'; return; }
  rebuildVectors();
  hooks.refresh();
  $('osm-status').textContent = `${buildingsRaw.length} bâtiments (BD TOPO)`;
}

// ---------- Mise en forme pour deck.gl ----------
export function rebuildVectors() {
  const { store, ground } = state;
  paths = []; buildings = [];
  if (!store || !ground) return;
  const [ox, oy] = store.origin;
  if (ways) {
    const on = { path: $('osm-roads').checked, road: $('osm-roads').checked, water: $('osm-water').checked, rail: $('osm-rail').checked };
    for (const way of ways) {
      if (!on[way.kind]) continue;
      const path = [];
      for (let i = 0; i < way.pts.length; i++) {
        const [x1, y1] = [way.pts[i][0] - ox, way.pts[i][1] - oy];
        const [x0, y0] = i ? [way.pts[i - 1][0] - ox, way.pts[i - 1][1] - oy] : [x1, y1];
        const steps = i ? Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 4)) : 1; // densifie tous les ~4 m
        for (let k = i ? 1 : 0; k <= (i ? steps : 0); k++) {
          const x = x0 + ((x1 - x0) * k) / steps, y = y0 + ((y1 - y0) * k) / steps;
          path.push([x, y, groundZ(ground, x, y) + 1.5]);
        }
      }
      paths.push({ path, color: STYLE[way.kind], width: way.kind === 'road' ? 3 : 2 });
    }
  }
  if (buildingsRaw && $('osm-buildings').checked) {
    for (const b of buildingsRaw) {
      const ring = b.ring.map((p) => [p[0] - ox, p[1] - oy]);
      const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
      const base = groundZ(ground, cx, cy);
      buildings.push({ polygon: ring.map((p) => [p[0], p[1], base]), h: b.h > 0 ? b.h : 6 });
    }
  }
}

function layers(k) {
  if ($('cut-on').checked) return []; // en mode coupe les tracés encombrent la tranche
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
  const out = [];
  if (buildings.length) {
    out.push(new PolygonLayer({
      id: 'buildings', data: buildings, getPolygon: (d) => d.polygon, getElevation: (d) => d.h, extruded: true, wireframe: true,
      getFillColor: [230, 235, 245, 70], getLineColor: [255, 255, 255, 170], lineWidthMinPixels: 1, modelMatrix: m,
      material: { ambient: 0.7, diffuse: 0.5, shininess: 8 },
    }));
  }
  if (paths.length) {
    out.push(new PathLayer({ id: 'osm', data: paths, getPath: (d) => d.path, getColor: (d) => d.color, getWidth: (d) => d.width, widthUnits: 'pixels', capRounded: true, jointRounded: true, modelMatrix: m }));
  }
  return out;
}

export function initVectors() {
  hooks.layerProviders.push(layers);
  $('vec-source').onchange = async () => { await loadVectors(); };
  for (const id of ['osm-roads', 'osm-water', 'osm-rail']) $(id).onchange = () => { rebuildVectors(); hooks.refresh(); };
  $('osm-buildings').onchange = async () => {
    if ($('osm-buildings').checked) await loadBuildings();
    rebuildVectors(); hooks.refresh();
  };
}
