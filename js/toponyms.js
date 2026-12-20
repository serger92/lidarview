// Noms de lieux dans la scène 3D : lieux-dits, hameaux, quartiers, sommets, cols, cours et plans d'eau nommés.
// Source : couche « toponymie » de la BD TOPO (WFS de la Géoplateforme IGN), une requête par dalle, gardée en mémoire pour la scène.
import { LineLayer, TextLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { groundZ } from './ground.js';
import { normalize, pickLabels, sizeOf, FAMILIES } from './toponymscore.js';

const WFS = 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&OUTPUTFORMAT=application/json&SRSNAME=EPSG:2154&COUNT=5000&TYPENAMES=BDTOPO_V3:toponymie&PROPERTYNAME=classe_de_l_objet,nature_de_l_objet,graphie_du_toponyme,cleabs_de_l_objet,geometrie';
// Importance des lieux habités (1 = chef-lieu… 6) : absente de « toponymie », lue dans « zone_d_habitation » et rapprochée par cleabs
const WFS_IMP = WFS.replace(/TYPENAMES=.*$/, 'TYPENAMES=BDTOPO_V3:zone_d_habitation&PROPERTYNAME=cleabs,importance');
const SOURCE = ' — source : BD TOPO® IGN (Géoplateforme)', TIMEOUT = 20000;
const TEXT = { place: [255, 255, 255], relief: [255, 228, 175], water: [175, 218, 255], local: [228, 230, 235] }; // texte clair, cerné de sombre : lisible sur fond clair comme sombre
const STEM = { place: [240, 240, 240, 220], relief: [235, 170, 80, 230], water: [90, 165, 255, 230], local: [170, 175, 185, 220] };
const OUTLINE = [14, 17, 24, 255];

let on = false, level = 'normal', fams = new Set(FAMILIES);
const tiles = new Map(), failed = new Set(); // entités brutes par dalle (clé : emprise) ; dalles en échec, pas redemandées toutes seules
let pending = 0, run = 0, built = null; // built : { key, ground, labels, total }

const info = (t) => { const e = $('tn-info'); if (e) e.textContent = t; };
const boxes = () => (state.tileBoxes?.length ? state.tileBoxes : state.tileBox ? [state.tileBox] : []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Chargement ----------
async function getJson(u, tries) {
  for (let a = 1; ; a++) {
    try { const r = await fetch(u, { signal: AbortSignal.timeout(TIMEOUT) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return (await r.json()).features || []; } catch (e) { if (a >= tries) throw e; await sleep(500); }
  }
}
async function fetchBox(box) {
  const [x0, y0, x1, y1] = box, q = '&CQL_FILTER=' + encodeURIComponent(`BBOX(geometrie,${x0},${y0},${x1},${y1},'EPSG:2154')`);
  // L'importance est facultative : un seul essai, et en cas d'échec les noms sont gardés sans elle
  const [feats, zones] = await Promise.all([getJson(WFS + q, 2), getJson(WFS_IMP + q, 1).catch((e) => { console.warn('toponymie (importance)', e); return []; })]);
  const imp = new Map(zones.map((z) => [z.properties?.cleabs, z.properties?.importance]));
  for (const f of feats) if (f.properties) f.properties.importance = +imp.get(f.properties.cleabs_de_l_objet) || null;
  return feats;
}

// Demande les dalles de la scène pas encore reçues (4 à la fois) ; appelé à la demande, quand la case est cochée
async function load() {
  const todo = boxes().filter((b) => !tiles.has(b.join()) && !failed.has(b.join()));
  if (!on || pending || !todo.length) return;
  const token = state.loadToken, my = ++run;
  pending = todo.length; info('Recherche des noms de lieux…');
  for (let i = 0; i < todo.length; i += 4) {
    const res = await Promise.all(todo.slice(i, i + 4).map((b) => fetchBox(b).catch((e) => { console.warn('toponymie', e); return null; })));
    if (my !== run) return; // remise à zéro entre-temps
    if (token !== state.loadToken) { pending = 0; return; } // une autre scène a pris le relais
    res.forEach((f, j) => { const k = todo[i + j].join(); f ? tiles.set(k, f) : failed.add(k); });
  }
  pending = 0; built = null;
  hooks.refresh(); // redessine, et relance un chargement si des dalles sont arrivées entre-temps
}

// ---------- Étiquettes ----------
function build() {
  const s = state.store, bs = boxes();
  if (!s || !bs.length) return null;
  const key = [bs.length, tiles.size, failed.size, level, [...fams].join(), s.origin.join(), s.radius].join('|');
  if (built && built.key === key && built.ground === state.ground) return built;
  const raw = [];
  for (const b of bs) raw.push(...(tiles.get(b.join()) || []));
  const span = (i) => Math.max(...bs.map((b) => b[i + 2])) - Math.min(...bs.map((b) => b[i])), size = Math.max(span(0), span(1)), g = state.ground;
  const { labels, total } = pickLabels(normalize(raw, s.origin), { families: [...fams], half: s.radius, size: Math.max(size, 200), level });
  const lift = Math.min(40, Math.max(6, size * 0.012)); // hauteur du trait d'ancrage (m)
  for (const l of labels) { l.z = g ? groundZ(g, l.x, l.y) : s.zMin; l.top = l.z + lift * (l.rank <= 2 ? 1.6 : 1); }
  built = { key, ground: g, labels, total };
  report();
  return built;
}

function report() {
  if (!on) { info(''); return; }
  if (pending) { info('Recherche des noms de lieux…'); return; }
  const bs = boxes(), miss = bs.filter((b) => failed.has(b.join())).length;
  if (!built) return;
  const n = built.labels.length, tail = miss ? ` (${miss} dalle${miss > 1 ? 's' : ''} sans réponse : décoche puis recoche pour réessayer)` : '';
  if (miss && miss === bs.length) info('Noms de lieux indisponibles (service IGN saturé ou hors ligne) : décoche puis recoche pour réessayer.');
  else if (!built.total) info((fams.size < FAMILIES.length ? 'Aucun nom pour les familles cochées' : 'Aucun nom de lieu dans cette scène') + tail + SOURCE);
  else info(`${n} nom${n > 1 ? 's affichés' : ' affiché'} sur ${built.total}${tail}${SOURCE}`);
}

function layers(k) {
  if (!on || !state.store) return [];
  if (!pending && boxes().some((b) => !tiles.has(b.join()) && !failed.has(b.join()))) load(); // dalle ajoutée à la scène
  const b = build();
  if (!b?.labels.length) return [];
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], noDepth = { depthCompare: 'always' };
  return [
    new LineLayer({ id: 'toponym-stems', data: b.labels, getSourcePosition: (d) => [d.x, d.y, d.z], getTargetPosition: (d) => [d.x, d.y, d.top], getColor: (d) => STEM[d.fam], getWidth: 1.5, widthUnits: 'pixels', modelMatrix: m, parameters: noDepth }),
    new TextLayer({
      id: 'toponym-labels', data: b.labels, getPosition: (d) => [d.x, d.y, d.top], getText: (d) => d.name, getSize: (d) => sizeOf(d.rank), sizeUnits: 'pixels', getColor: (d) => TEXT[d.fam],
      getTextAnchor: 'middle', getAlignmentBaseline: 'bottom', getPixelOffset: [0, -3], fontFamily: 'system-ui, sans-serif', fontWeight: 600, characterSet: 'auto',
      fontSettings: { sdf: true, fontSize: 64, buffer: 16, radius: 16 }, outlineWidth: 0.85, outlineColor: OUTLINE, // contour sombre (champ de distance)
      modelMatrix: m, parameters: noDepth,
    }),
  ];
}

// ---------- Interface ----------
export function resetToponyms() {
  tiles.clear(); failed.clear(); pending = 0; run++; built = null; // la case reste cochée : les noms de la scène suivante seront demandés à son affichage
  info('');
}

export function initToponyms() {
  if (!$('tn-on')) return;
  // État lu dans la page : le navigateur peut avoir restauré cases et liste au rechargement, sans événement change
  on = $('tn-on').checked; level = $('tn-density').value; fams = new Set(FAMILIES.filter((f) => $('tn-' + f).checked));
  $('tn-on').onchange = () => { on = $('tn-on').checked; failed.clear(); built = null; if (on) load(); report(); hooks.refresh(); };
  for (const f of FAMILIES) $('tn-' + f).onchange = () => { $('tn-' + f).checked ? fams.add(f) : fams.delete(f); built = null; hooks.refresh(); };
  $('tn-density').onchange = () => { level = $('tn-density').value; built = null; hooks.refresh(); };
  hooks.layerProviders.push(layers);
}
