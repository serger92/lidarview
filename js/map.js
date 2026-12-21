// Carte 2D (MapLibre) : fonds, couches IGN, grille des dalles LiDAR HD, sélection multiple, coordonnées.
import maplibregl from 'maplibre-gl';
import { $, status, fmtLL, showCoords, esc, motionMs } from './util.js';
import { gmapsOn, openGoogleMaps } from './gmaps.js';
import { toL93, toWgs, tileBBox } from './geo.js';
import { openTiles } from './loader.js';
import { makePad } from './pad.js';
import { prewarm } from './prewarm.js';
import { makeCompass } from './compass.js';

const MIN_ZOOM_TILES = 13;
const MAX_TILES = 36;
const EMPTY = { type: 'FeatureCollection', features: [] };

const wmts = (layer, fmt = 'image/png', style = 'normal') =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=${style}&FORMAT=${fmt}&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;

// Fonds (un seul visible) et couches de superposition (cases à cocher)
const RASTERS = {
  ortho: wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'),
  plan: wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'),
  osm: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  h2016: wmts('ORTHOIMAGERY.ORTHOPHOTOS2016-2020', 'image/jpeg'), h2011: wmts('ORTHOIMAGERY.ORTHOPHOTOS2011-2015', 'image/jpeg'), h2006: wmts('ORTHOIMAGERY.ORTHOPHOTOS2006-2010', 'image/jpeg'), h2000: wmts('ORTHOIMAGERY.ORTHOPHOTOS2000-2005', 'image/jpeg'),
  h1980: wmts('ORTHOIMAGERY.ORTHOPHOTOS.1980-1995', 'image/png', 'BDORTHOHISTORIQUE'), h1965: wmts('ORTHOIMAGERY.ORTHOPHOTOS.1965-1980', 'image/png', 'BDORTHOHISTORIQUE'), h1950: wmts('ORTHOIMAGERY.ORTHOPHOTOS.1950-1965', 'image/png', 'BDORTHOHISTORIQUE'),
  lidar: wmts('IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW'), // ombrage du MNT LiDAR HD : n'existe que là où le LiDAR HD est publié
  cadastre: wmts('CADASTRALPARCELS.PARCELLAIRE_EXPRESS', 'image/png', 'PCI%20vecteur'),
  roads: wmts('TRANSPORTNETWORKS.ROADS'),
  rail: wmts('TRANSPORTNETWORKS.RAILWAYS'),
  hydro: wmts('HYDROGRAPHY.HYDROGRAPHY'),
  names: wmts('GEOGRAPHICALNAMES.NAMES'),
  // fonds sans clé d'accès (Esri, CARTO, OpenStreetMap France, CyclOSM) : des alternatives aux cartes commerciales qui exigent une clé
  esri: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  esristreet: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
  esritopo: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
  esrilight: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  esridark: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  cyclosm: 'https://a.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
  osmfr: 'https://a.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png',
};
const EXTRA_META = {
  esri: { maxzoom: 19, attribution: '© Esri, Maxar, Earthstar Geographics' },
  esristreet: { maxzoom: 19, attribution: '© Esri, HERE, Garmin, OpenStreetMap contributors' },
  esritopo: { maxzoom: 19, attribution: '© Esri, HERE, Garmin, USGS, OpenStreetMap contributors' },
  esrilight: { maxzoom: 16, attribution: '© Esri, HERE, Garmin, OpenStreetMap contributors' },
  esridark: { maxzoom: 16, attribution: '© Esri, HERE, Garmin, OpenStreetMap contributors' },
  cyclosm: { maxzoom: 20, attribution: '© CyclOSM, © OpenStreetMap contributors' },
  osmfr: { maxzoom: 20, attribution: '© OpenStreetMap France, © les contributeurs d\'OpenStreetMap' },
};
const BASES = ['ortho', 'plan', 'osm', 'h2016', 'h2011', 'h2006', 'h2000', 'h1980', 'h1965', 'h1950', ...Object.keys(EXTRA_META)];

export const map = new maplibregl.Map({
  container: 'map',
  style: {
    version: 8,
    sources: Object.fromEntries(Object.entries(RASTERS).map(([k, u]) => [k, { type: 'raster', tiles: [u], tileSize: 256, maxzoom: EXTRA_META[k]?.maxzoom ?? (k.startsWith('h') ? 18 : 19), attribution: EXTRA_META[k]?.attribution ?? (k === 'osm' ? '© OpenStreetMap' : '© IGN') }])),
    layers: Object.keys(RASTERS).map((k) => ({ id: k, type: 'raster', source: k, layout: { visibility: k === 'ortho' || k === 'lidar' ? 'visible' : 'none' }, paint: k === 'lidar' ? { 'raster-opacity': 0.35 } : {} })),
  },
  center: [2.35, 46.6],
  zoom: 5.5,
  hash: true,
  preserveDrawingBuffer: true, // nécessaire pour l'export d'image de la carte
});

// ---------- Sélection de plusieurs dalles ----------
const tileIndex = new Map(); // coordonnees_nw → feature complète (le rendu vectoriel de MapLibre découpe les polygones)
const selected = new Map();
let viewFeatures = [];
const toTile = (f) => ({ id: f.properties.coordonnees_nw, source: f.properties.url_npl.replace(/^http:/, 'https:'), bbox: tileBBox(f.properties.coordonnees_nw) });

function updateSelection() {
  map.getSource('sel').setData({ type: 'FeatureCollection', features: [...selected.values()] });
  const n = selected.size;
  $('sel-load').hidden = $('sel-clear').hidden = n === 0;
  for (const f of selected.values()) prewarm(toTile(f));
  $('sel-load').textContent = `Charger ${n} dalle${n > 1 ? 's' : ''}`;
}
function toggleTile(f) {
  const id = f.properties.coordonnees_nw;
  if (selected.has(id)) selected.delete(id);
  else if (selected.size >= MAX_TILES) { status(`Maximum ${MAX_TILES} dalles à la fois.`); return; }
  else selected.set(id, f);
  updateSelection();
}

// Ouvre une dalle par son identifiant (« 0942-6538 ») : centre la carte dessus, attend l'index des dalles de l'IGN puis charge le nuage
export async function openTileById(id) {
  const bb = tileBBox(id), [lon, lat] = toWgs.forward([(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2]);
  if (!map.isStyleLoaded() || !map.getSource('tiles')) await new Promise((r) => map.once('style.load', r));
  map.jumpTo({ center: [lon, lat], zoom: 14 });
  for (let i = 0; i < 40; i++) {
    await refreshTiles();
    const f = tileIndex.get(id);
    if (f?.properties.url_npl) { openTiles([toTile(f)], id); return true; }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

// Quartier : la dalle ouverte et ses huit voisines (3 × 3 km), chargées ensemble avec un budget de points adapté
export function neighbourIds(id) {
  const [a, b] = id.split('-').map(Number), out = [];
  for (let dy = 1; dy >= -1; dy--) for (let dx = -1; dx <= 1; dx++) out.push(`${String(a + dx).padStart(4, '0')}-${String(b + dy).padStart(4, '0')}`);
  return out;
}
export async function openNeighbourhood(centerId) {
  const ids = neighbourIds(centerId), cql = `coordonnees_nw IN (${ids.map((i) => `'${i}'`).join(',')})`;
  const url = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=IGNF_LIDAR-HD_METADONNEE:metadata&OUTPUTFORMAT=application/json&COUNT=20&PROPERTYNAME=geom,url_npl,coordonnees_nw&CQL_FILTER=' + encodeURIComponent(cql);
  status('Recherche des dalles voisines…');
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const gj = await (await fetch(url)).json(), tiles = gj.features.filter((f) => f.properties.url_npl).map(toTile);
      if (tiles.length < 2) { status('Pas de dalle voisine publiée ici.'); return; }
      openTiles(tiles, `quartier ${centerId} (${tiles.length} dalles)`); return;
    } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  status('Erreur WFS IGN : dalles voisines indisponibles.');
}

let tilesAbort;
export async function refreshTiles() {
  if (map.getZoom() < MIN_ZOOM_TILES) {
    map.getSource('tiles').setData(EMPTY);
    status('Zoome sur la carte (≥ 13) pour voir les dalles LiDAR HD, puis clique une dalle.');
    return;
  }
  const b = map.getBounds();
  const cql = `BBOX(geom,${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()},'EPSG:4326')`;
  const url =
    'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature' +
    '&TYPENAMES=IGNF_LIDAR-HD_METADONNEE:metadata&OUTPUTFORMAT=application/json&COUNT=1500' +
    '&PROPERTYNAME=geom,url_npl,coordonnees_nw,nombre_points,capteur,date_debut_acquisition,date_fin_acquisition,moe_acquisition,code_mission,procede_classement&CQL_FILTER=' + encodeURIComponent(cql);
  tilesAbort?.abort();
  tilesAbort = new AbortController();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, { signal: tilesAbort.signal });
      const gj = await r.json(); // le WFS IGN renvoie parfois une page d'erreur : on réessaie
      map.getSource('tiles').setData(gj);
      viewFeatures = gj.features;
      for (const f of gj.features) tileIndex.set(f.properties.coordonnees_nw, f);
      status(`${gj.features.length} dalles — clique pour charger.`);
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
      if (attempt === 2) status('Erreur WFS IGN : ' + e.message);
      else await new Promise((res) => setTimeout(res, 500));
    }
  }
}

// ---------- Pavé de navigation : zoom, déplacement dans les 4 directions, vue d'ensemble ----------
const PAN_STEP = 0.35; // part de la taille de la carte parcourue à chaque clic
const HOME_VIEW = { center: [2.35, 46.6], zoom: 5.5 };

// Boussole de la carte : le cadran tourne avec la carte ; un clic remet le nord en haut
class Compass {
  onAdd(m) {
    const c = makeCompass(() => m.easeTo({ bearing: 0, pitch: 0, duration: motionMs(400) }), 'clic droit glissé (ou Ctrl + glisser) pour tourner la carte');
    this.el = c.el; this.el.classList.add('maplibregl-ctrl');
    const update = () => c.set(-m.getBearing());
    m.on('rotate', update); m.on('load', update); update();
    return this.el;
  }
  onRemove() { this.el.remove(); }
}

class NavPad {
  onAdd(m) {
    const pan = (dx, dy) => {
      const c = m.getCanvas();
      m.panBy([dx * c.clientWidth * PAN_STEP, dy * c.clientHeight * PAN_STEP], { duration: motionMs(250) });
    };
    // disposition 3 × 3 : [+] [▲] [−] / [◀] [⌂] [▶] / [ ] [▼] [ ]
    this.el = makePad([
      ['zoom-in', 'plus', 'Zoom avant', () => m.zoomIn({ duration: motionMs(250) })],
      ['pan-up', 'up', 'Vers le nord', () => pan(0, -1)],
      ['zoom-out', 'minus', 'Zoom arrière', () => m.zoomOut({ duration: motionMs(250) })],
      ['pan-left', 'left', "Vers l'ouest", () => pan(-1, 0)],
      ['home', 'home', "Vue d'ensemble de la France", () => m.flyTo({ ...HOME_VIEW, duration: motionMs(900) }), false],
      ['pan-right', 'right', "Vers l'est", () => pan(1, 0)],
      null,
      ['pan-down', 'down', 'Vers le sud', () => pan(0, 1)],
      null,
    ], 'maplibregl-ctrl');
    return this.el;
  }
  onRemove() { this.el.remove(); }
}

// ---------- Infos d'une dalle au survol (métadonnées IGN) ----------
const fmtDay = (s) => (s ? new Date(String(s).replace('Z', '')).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '?');
let dwell = 0;
function showTileInfo(e) {
  const p = e.features?.[0]?.properties;
  if (!p) return;
  clearTimeout(dwell); // survol prolongé d'une dalle : on prépare son ouverture (cache de la hiérarchie)
  const id = p.coordonnees_nw;
  dwell = setTimeout(() => { const f = tileIndex.get(id); if (f?.properties.url_npl) prewarm(toTile(f)); }, 700);
  let sensors = [];
  try { sensors = [...new Set(JSON.parse(p.capteur || '[]').map((c) => String(c).split(':')[0].trim()))]; } catch { /* champ non JSON */ }
  const n = Number(p.nombre_points) || 0;
  const row = (k, v) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`;
  const box = $('tileinfo');
  box.innerHTML = `<b>Dalle ${esc(p.coordonnees_nw)}</b><table>` +
    row('Acquisition', p.date_debut_acquisition === p.date_fin_acquisition ? fmtDay(p.date_fin_acquisition) : `${fmtDay(p.date_debut_acquisition)} → ${fmtDay(p.date_fin_acquisition)}`) +
    row('Capteur', sensors.join(', ') || '?') +
    (n ? row('Points', `${(n / 1e6).toFixed(1)} M · ${(n / 1e6).toFixed(0)} pts/m²`) : '') +
    row('Classement', p.procede_classement || '?') +
    row('Mission', `${p.code_mission || '?'}${p.moe_acquisition ? ' · ' + p.moe_acquisition : ''}`) + '</table>';
  box.hidden = false;
  const w = box.offsetWidth, h = box.offsetHeight, x = e.originalEvent.clientX, y = e.originalEvent.clientY;
  box.style.left = Math.min(x + 16, innerWidth - w - 8) + 'px'; // reste dans la fenêtre
  box.style.top = Math.min(y + 16, innerHeight - h - 8) + 'px';
}

// ---------- Tuiles refusées par le serveur (erreur 400 / limitation de débit) : on les redemande, 2 fois au plus par 30 s ----------
const retryLog = new Map(), retryTimers = new Map();
function watchTileErrors() {
  map.on('error', (e) => {
    const id = e.sourceId;
    if (!id || !RASTERS[id] || !e.tile || retryTimers.has(id)) return;
    const now = Date.now(), log = (retryLog.get(id) || []).filter((t) => now - t < 30000);
    if (log.length >= 2) return;
    retryTimers.set(id, setTimeout(() => {
      retryTimers.delete(id);
      retryLog.set(id, [...log, Date.now()]);
      map.getSource(id)?.setTiles?.([RASTERS[id]]); // recharge les tuiles de la source
    }, 1500 + log.length * 2500));
  });
}

export function initMap() {
  watchTileErrors();
  $('base').onchange = (e) => BASES.forEach((b) => map.setLayoutProperty(b, 'visibility', b === e.target.value ? 'visible' : 'none'));
  document.querySelectorAll('#maplayers [data-layer]').forEach((c) => {
    c.onchange = () => map.setLayoutProperty(c.dataset.layer, 'visibility', c.checked ? 'visible' : 'none');
  });
  map.addControl(new NavPad(), 'bottom-right');
  map.addControl(new Compass(), 'bottom-right'); // ajoutée après : s'empile au-dessus du pavé

  map.on('mousemove', (e) => {
    const { lat, lng } = e.lngLat;
    const [x, y] = toL93.forward([lng, lat]);
    showCoords(`${fmtLL(lat, lng)} · L93 ${x.toFixed(0)}, ${y.toFixed(0)} · zoom ${map.getZoom().toFixed(1)}`, `${lat.toFixed(6)}, ${lng.toFixed(6)}`);
  });

  map.once('style.load', () => {
    map.addSource('tiles', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'tiles-fill', type: 'fill', source: 'tiles', paint: { 'fill-color': '#2f9bff', 'fill-opacity': 0.12 } });
    map.addLayer({ id: 'tiles-line', type: 'line', source: 'tiles', paint: { 'line-color': '#7cc4ff', 'line-width': 1 } });
    map.addSource('sel', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'sel-fill', type: 'fill', source: 'sel', paint: { 'fill-color': '#ffb02e', 'fill-opacity': 0.3 } });
    map.addLayer({ id: 'sel-line', type: 'line', source: 'sel', paint: { 'line-color': '#ffb02e', 'line-width': 2.5 } });
    map.on('mouseleave', 'tiles-fill', () => { $('tileinfo').hidden = true; clearTimeout(dwell); });
    map.on('mousemove', 'tiles-fill', showTileInfo);
    map.on('click', 'tiles-fill', (e) => {
      if (gmapsOn()) return; // mode Google Maps : le clic ne charge pas de dalle
      const f = tileIndex.get(e.features[0].properties.coordonnees_nw);
      if (!f?.properties.url_npl) return;
      if ($('multi').checked || e.originalEvent.shiftKey) toggleTile(f); // sélection multiple (ou Maj + clic)
      else openTiles([toTile(f)], f.properties.coordonnees_nw);
    });
    map.on('moveend', refreshTiles);
    refreshTiles();
  });

  map.on('click', (e) => { if (gmapsOn()) openGoogleMaps(e.lngLat.lat, e.lngLat.lng); });

  $('multi').onchange = () => { $('sel-view').hidden = !$('multi').checked; };
  $('sel-view').onclick = () => {
    for (const f of viewFeatures) if (f.properties.url_npl && selected.size < MAX_TILES) selected.set(f.properties.coordonnees_nw, f);
    if (viewFeatures.length > MAX_TILES) status(`${viewFeatures.length} dalles dans la vue : seules les ${MAX_TILES} premières sont sélectionnées.`);
    updateSelection();
  };
  $('sel-clear').onclick = () => { selected.clear(); updateSelection(); };
  $('sel-load').onclick = () => { const t = [...selected.values()].map(toTile); openTiles(t, `${t.length} dalles`); };
}
