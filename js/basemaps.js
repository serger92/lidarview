// Fonds de carte proposés dans la moitié droite de la vue comparée (tuiles WMTS de la Géoplateforme IGN, WMS Géorisques, OpenStreetMap, OpenTopoMap)
// et modes de couleur du nuage affichables à droite. Données et construction du style MapLibre : aucune dépendance au DOM.

const wmts = (layer, fmt = 'image/png', style = 'normal') =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=${style}&FORMAT=${fmt}&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
const risk = (layer) => `https://www.georisques.gouv.fr/services?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layer}&STYLES=&FORMAT=image/png&TRANSPARENT=true&CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox-epsg-3857}`;

const PLAN = { url: wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), maxzoom: 19 };
const IGN = '© IGN (Géoplateforme)';

// Chaque fond : couches de tuiles superposées dans l'ordre (la première est dessous), fond uni optionnel, mention de source
export const BASEMAPS = [
  { id: 'ortho', group: 'Satellite et photos', label: 'Carte satellite (orthophoto IGN)', layers: [{ url: wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), maxzoom: 19 }], attribution: IGN },
  { id: 'cadastre', group: 'Satellite et photos', label: 'Satellite + cadastre', layers: [{ url: wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), maxzoom: 19 }, { url: wmts('CADASTRALPARCELS.PARCELLAIRE_EXPRESS', 'image/png', 'PCI%20vecteur'), maxzoom: 19 }], attribution: IGN },
  { id: 'hist1950', group: 'Satellite et photos', label: 'Photos aériennes 1950-1965', layers: [{ url: wmts('ORTHOIMAGERY.ORTHOPHOTOS.1950-1965', 'image/png', 'BDORTHOHISTORIQUE'), maxzoom: 18 }], attribution: IGN },
  { id: 'hist1965', group: 'Satellite et photos', label: 'Photos aériennes 1965-1980', layers: [{ url: wmts('ORTHOIMAGERY.ORTHOPHOTOS.1965-1980', 'image/png', 'BDORTHOHISTORIQUE'), maxzoom: 18 }], attribution: IGN },
  { id: 'hist1980', group: 'Satellite et photos', label: 'Photos aériennes 1980-1995', layers: [{ url: wmts('ORTHOIMAGERY.ORTHOPHOTOS.1980-1995', 'image/png', 'BDORTHOHISTORIQUE'), maxzoom: 18 }], attribution: IGN },
  { id: 'plan', group: 'Cartes', label: 'Plan IGN', layers: [PLAN], attribution: IGN },
  { id: 'osm', group: 'Cartes', label: 'OpenStreetMap', layers: [{ url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxzoom: 19 }], attribution: '© les contributeurs d\'OpenStreetMap' },
  { id: 'topo', group: 'Cartes', label: 'OpenTopoMap (relief et sentiers)', layers: [{ url: 'https://tile.opentopomap.org/{z}/{x}/{y}.png', maxzoom: 17 }], attribution: '© OpenTopoMap (CC-BY-SA), © OpenStreetMap' },
  { id: 'esri', group: 'Autres fonds (sans clé)', label: 'Satellite Esri (photos du monde)', layers: [{ url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', maxzoom: 19 }], attribution: '© Esri, Maxar, Earthstar Geographics' },
  { id: 'esristreet', group: 'Autres fonds (sans clé)', label: 'Plan routier Esri', layers: [{ url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', maxzoom: 19 }], attribution: '© Esri, HERE, Garmin, OpenStreetMap contributors' },
  { id: 'esritopo', group: 'Autres fonds (sans clé)', label: 'Carte topographique Esri', layers: [{ url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', maxzoom: 19 }], attribution: '© Esri, HERE, Garmin, USGS, OpenStreetMap contributors' },
  { id: 'voyager', group: 'Autres fonds (sans clé)', label: 'Carto Voyager (plan clair et lisible)', layers: [{ url: 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png', maxzoom: 19 }], attribution: '© CARTO, © OpenStreetMap contributors' },
  { id: 'cartolight', group: 'Autres fonds (sans clé)', label: 'Carto clair (sobre, pour superposer)', layers: [{ url: 'https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png', maxzoom: 19 }], attribution: '© CARTO, © OpenStreetMap contributors' },
  { id: 'cartodark', group: 'Autres fonds (sans clé)', label: 'Carto sombre (nuit)', layers: [{ url: 'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png', maxzoom: 19 }], attribution: '© CARTO, © OpenStreetMap contributors' },
  { id: 'cyclosm', group: 'Autres fonds (sans clé)', label: 'CyclOSM (vélo, sentiers)', layers: [{ url: 'https://a.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png', maxzoom: 19 }], attribution: '© CyclOSM, © OpenStreetMap contributors' },
  { id: 'osmfr', group: 'Autres fonds (sans clé)', label: 'OpenStreetMap France', layers: [{ url: 'https://a.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', maxzoom: 19 }], attribution: '© OpenStreetMap France, © les contributeurs d\'OpenStreetMap' },
  { id: 'relief', group: 'Relief', label: 'Ombrage du relief (IGN)', bg: '#e9e9e9', layers: [{ url: wmts('ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW', 'image/png', 'estompage_grayscale'), maxzoom: 15 }], attribution: IGN },
  { id: 'slopes', group: 'Relief', label: 'Pente du terrain (IGN)', layers: [{ url: wmts('ELEVATION.SLOPES', 'image/jpeg'), maxzoom: 14 }], attribution: IGN },
  { id: 'forest', group: 'Thématiques', label: 'Forêt (BD Forêt)', layers: [PLAN, { url: wmts('LANDCOVER.FORESTINVENTORY.V2'), maxzoom: 16, opacity: 0.8 }], attribution: IGN },
  { id: 'clc', group: 'Thématiques', label: 'Occupation du sol (Corine Land Cover 2018)', layers: [PLAN, { url: wmts('LANDCOVER.CLC18_FR', 'image/png', 'CORINE%20Land%20Cover%20-%20France%20m%C3%A9tropolitaine'), maxzoom: 16, opacity: 0.7 }], attribution: IGN + ', Copernicus' },
  { id: 'geol', group: 'Thématiques', label: 'Géologie (BRGM, 1/250 000)', layers: [{ url: wmts('BRGM_SCAN_F_GEOL250', 'image/jpeg'), maxzoom: 14 }], attribution: '© BRGM, via la Géoplateforme IGN' },
  { id: 'flood', group: 'Thématiques', label: 'Risques : communes avec un PPR inondation', layers: [PLAN, { url: risk('PPRN_COMMUNE_RISQINOND_APPROUV'), maxzoom: 17, opacity: 0.65 }], attribution: IGN + ', Géorisques' },
  { id: 'landslide', group: 'Thématiques', label: 'Risques : communes avec un PPR mouvements de terrain', layers: [PLAN, { url: risk('PPRN_COMMUNE_MVT_APPROUV'), maxzoom: 17, opacity: 0.65 }], attribution: IGN + ', Géorisques' },
  { id: 'etatmajor', group: 'Cartes anciennes', label: 'Carte d\'état-major (1820-1866)', layers: [{ url: wmts('GEOGRAPHICALGRIDSYSTEMS.ETATMAJOR40', 'image/jpeg'), maxzoom: 15 }], attribution: IGN },
  { id: 'cassini', group: 'Cartes anciennes', label: 'Carte de Cassini (XVIIIe siècle)', layers: [{ url: wmts('BNF-IGNF_GEOGRAPHICALGRIDSYSTEMS.CASSINI'), maxzoom: 14 }], attribution: IGN + ', BnF' },
];
export const basemap = (id) => BASEMAPS.find((b) => b.id === id);

// Le nuage lui-même, recoloré à droite (valeur « cloud » = couleurs de l'orthophoto)
export const CLOUD_MODES = [
  ['cloud', 'Nuage + orthophoto'], ['cloud:class', 'Nuage : classification'], ['cloud:height', 'Nuage : altitude'], ['cloud:agl', 'Nuage : hauteur au-dessus du sol'],
  ['cloud:slope', 'Nuage : pente du terrain'], ['cloud:rgb', 'Nuage : couleurs du LiDAR (RVB)'], ['cloud:intensity', 'Nuage : intensité'],
];
export const isMapChoice = (v) => v.startsWith('map:');
export const cloudMode = (v) => (v === 'cloud' ? 'ortho' : v.slice(6)); // mode de couleur du nuage affiché à droite

// Style MapLibre d'un fond : fond uni + une couche raster par source
export function styleFor(b) {
  const sources = {}, layers = [{ id: 'bg', type: 'background', paint: { 'background-color': b.bg || '#cfd3d8' } }];
  b.layers.forEach((l, i) => {
    sources['s' + i] = { type: 'raster', tiles: [l.url], tileSize: 256, maxzoom: l.maxzoom || 18 };
    layers.push({ id: 'l' + i, type: 'raster', source: 's' + i, paint: { 'raster-opacity': l.opacity ?? 1, 'raster-fade-duration': 0 } });
  });
  return { version: 8, sources, layers };
}
