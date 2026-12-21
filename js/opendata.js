// Données ouvertes : couches d'information publique superposées à la scène 3D, chargées à la demande sur l'emprise des dalles ouvertes.
// Sources : DVF (data.gouv.fr), Géoportail de l'urbanisme, Géorisques, OpenStreetMap (patrimoine), Natura 2000 / ZNIEFF (INPN via API Carto), Hub'Eau, ADEME (DPE),
// geo.api.gouv.fr, recherche d'entreprises (SIRENE), CORINE Land Cover (IGN). Aucune donnée n'est envoyée : seules des emprises géographiques sont demandées.
import { PathLayer, ScatterplotLayer, TextLayer } from 'deck.gl';
import { $ } from './util.js';
import { state, hooks } from './state.js';
import { toWgs, toL93 } from './geo.js';
import { groundZ } from './ground.js';
import { focusView } from './render.js';
import { tr } from './i18n.js';
import * as C from './opendatacore.js';
import { openDvf, openCard } from './dvfcard.js';

const OVERPASS = ['https://overpass.openstreetmap.fr/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url, opt = {}) {
  let err;
  for (let a = 0; a < 3; a++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(opt.timeout || 40000), ...opt.init }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); } catch (e) { err = e; await sleep(600 * (a + 1)); }
  }
  throw err;
}
const q = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

// Emprise des dalles ouvertes, en WGS84 : { w, s, e, n, cx, cy (centre), r (rayon en m) }
export function sceneBox() {
  const boxes = state.tileBoxes?.length ? state.tileBoxes : state.tileBox ? [state.tileBox] : [];
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map((b) => b[0])), y0 = Math.min(...boxes.map((b) => b[1])), x1 = Math.max(...boxes.map((b) => b[2])), y1 = Math.max(...boxes.map((b) => b[3]));
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((p) => toWgs.forward(p)), c = toWgs.forward([(x0 + x1) / 2, (y0 + y1) / 2]);
  return { w: Math.min(...corners.map((p) => p[0])), s: Math.min(...corners.map((p) => p[1])), e: Math.max(...corners.map((p) => p[0])), n: Math.max(...corners.map((p) => p[1])), cx: c[0], cy: c[1], r: Math.hypot(x1 - x0, y1 - y0) / 2 };
}
const L = (v) => v.toLocaleString('fr-FR');
const eur = (v) => `${L(Math.round(v))} €`;

// ---------- Sources ----------
// load(box) → { items, info, legend? } ; item = { lon, lat, text, color, label? } (point) ou { rings, color, text } (surface)
async function loadDvf(box) {
  const ds = await getJson('https://www.data.gouv.fr/api/1/datasets/demandes-de-valeurs-foncieres-geolocalisees/');
  const res = ds.resources.filter((r) => /^DVF 20\d\d/.test(r.title) && !/unique/i.test(r.title)).sort((a, b) => (a.title < b.title ? -1 : 1)).slice(-3);
  const rows = []; let cut = false;
  for (const r of res) {
    for (let page = 1; page <= 6; page++) {
      const j = await getJson(`https://tabular-api.data.gouv.fr/api/resources/${r.id}/data/?` + q({ page_size: 200, page, longitude__greater: box.w, longitude__less: box.e, latitude__greater: box.s, latitude__less: box.n }));
      for (const d of j.data) { d._res = r.id; d._rt = r.title; rows.push(d); } if (j.data.length < 200) break;
      if (page === 6) cut = true;
    }
  }
  const list = C.groupDvf(rows), S = C.dvfSummary(list);
  const items = list.map((m) => ({ dvf: m.detail, lon: m.lon, lat: m.lat, color: Number.isFinite(m.ppm2) ? C.priceColor(m.ppm2) : [170, 170, 190], label: m.value >= 1e6 ? `${(m.value / 1e6).toFixed(1)} M€` : `${Math.round(m.value / 1000)} k€`, text: `${m.date} · ${m.type} · ${eur(m.value)}${Number.isFinite(m.ppm2) ? ` · ${L(Math.round(m.ppm2))} €/m²` : ''}${m.address ? ' · ' + m.address : ''}` }));
  return { items, info: S.n ? `${L(S.n)} ventes${cut ? ' (liste partielle : zone très dense)' : ''} (${res.map((r) => r.title.replace('DVF ', '')).join(', ')})` + (S.nPpm ? ` · prix médian ${L(Math.round(S.median))} €/m² (entre ${L(Math.round(S.q1))} et ${L(Math.round(S.q3))} pour la moitié centrale, ${S.nPpm} logements)` : '') : 'Aucune vente enregistrée sur cette emprise.', gradient: 'linear-gradient(90deg, rgb(60,120,220), rgb(80,200,160), rgb(250,220,70), rgb(240,130,60), rgb(220,50,60))', legend: ['1 500 €/m²', '9 000 €/m²'], summary: S };
}
async function loadPlu(box) {
  const j = await getJson('https://apicarto.ign.fr/api/gpu/zone-urba?' + q({ geom: JSON.stringify(C.bboxPolygon([box.w, box.s, box.e, box.n])) }));
  const items = [], seen = new Set(), count = {};
  for (const f of j.features || []) {
    if (seen.has(f.id)) continue; seen.add(f.id);
    const p = f.properties, t = p.typezone; count[t] = (count[t] || 0) + 1;
    for (const ring of C.outerRings(f.geometry)) items.push({ rings: [C.thin(ring)], kind: t, color: C.zoneColor(t), text: `${p.libelle} · ${p.libelong || C.ZONE_NAME[t] || ''}`, url: p.urlfic });
  }
  return { items, info: items.length ? `${items.length} zones : ` + Object.entries(count).map(([t, n]) => `${t} ${n}`).join(' · ') + ' (U urbaine, AU à urbaniser, A agricole, N naturelle)' : 'Pas de plan local d\'urbanisme numérisé sur cette emprise.', chips: Object.entries(C.ZONE_COLOR).map(([t, c]) => [`${t} · ${C.ZONE_NAME[t]}`, c]) };
}
async function loadRisks(box) {
  const at = `${box.cx},${box.cy}`, rayon = Math.min(9500, Math.round(box.r * 1.05)), items = [];
  const g = async (path, extra = '') => getJson(`https://georisques.gouv.fr/api/v1/${path}${extra}`).catch(() => null);
  const [cav, mvt, gas, rga] = await Promise.all([g('cavites', `?latlon=${at}&rayon=${rayon}&page_size=100`), g('mvt', `?latlon=${at}&rayon=${rayon}&page_size=100`), g('gaspar/risques', `?latlon=${at}&rayon=100`), g('rga', `?latlon=${at}`)]);
  for (const d of C.parseGeorisquesPoints(cav, 'cavite')) items.push({ ...d, card: C.riskCard({ ...d, kind: 'cavite' }), color: [255, 150, 40] });
  for (const d of C.parseGeorisquesPoints(mvt, 'mvt')) items.push({ ...d, card: C.riskCard({ ...d, kind: 'mvt' }), color: [230, 50, 60] });
  const insee = cav?.data?.[0]?.code_insee || mvt?.data?.[0]?.code_insee || gas?.data?.[0]?.code_insee;
  let seism = null, radon = null;
  if (insee) [seism, radon] = await Promise.all([g('zonage_sismique', `?code_insee=${insee}`), g('radon', `?code_insee=${insee}`)]);
  const ris = [...new Set((gas?.data?.[0]?.risques_detail || []).map((r) => r.libelle_risque_long))].slice(0, 8);
  const lines = [];
  if (rga?.codeExposition) lines.push(`retrait-gonflement des argiles : ${C.RGA[rga.codeExposition] || rga.exposition || ''}`);
  if (seism?.data?.[0]) lines.push(`sismicité : zone ${seism.data[0].zone_sismicite}`);
  if (radon?.data?.[0]) lines.push(`radon : potentiel de classe ${radon.data[0].classe_potentiel} sur 3`);
  const nc = items.filter((i) => i.kind === 'cavite').length, nm = items.length - nc;
  return { items, info: `cavités (orange) : ${nc} · mouvements de terrain (rouge) : ${nm}${lines.length ? ' · ' + lines.join(' · ') : ''}${ris.length ? ' · risques recensés dans la commune : ' + ris.join(', ').toLowerCase() : ''}` };
}
async function loadHeritage(box) {
  const data = `[out:json][timeout:25];nwr["heritage"](${box.s},${box.w},${box.n},${box.e});out center tags 300;`;
  let j = null;
  for (const u of OVERPASS) { try { j = await getJson(u, { timeout: 30000, init: { method: 'POST', body: new URLSearchParams({ data }) } }); break; } catch { /* serveur suivant */ } }
  if (!j) throw new Error('overpass');
  const items = C.parseHeritage(j).map((d) => ({ card: C.heritageCard(d), lon: d.lon, lat: d.lat, color: [190, 120, 230], text: `${d.name}${d.level ? ` · protection ${d.level === '1' ? 'internationale' : d.level === '2' ? 'nationale' : d.level === '3' ? 'régionale' : d.level}` : ''}${d.ref ? ' · ' + d.ref : ''}` }));
  return { items, info: items.length ? `éléments protégés (monuments historiques et autres, d'après OpenStreetMap) : ${items.length}` : 'Aucun élément protégé recensé sur cette emprise.' };
}
async function loadNature(box) {
  const geom = JSON.stringify(C.bboxPolygon([box.w, box.s, box.e, box.n])), defs = [['znieff1', 'ZNIEFF type 1', [60, 200, 120]], ['znieff2', 'ZNIEFF type 2', [120, 210, 90]], ['natura-habitat', 'Natura 2000 habitats', [40, 170, 210]], ['natura-oiseaux', 'Natura 2000 oiseaux', [90, 130, 240]]];
  const items = [], chips = [], parts = [];
  await Promise.all(defs.map(async ([id, name, color]) => {
    const j = await getJson('https://apicarto.ign.fr/api/nature/' + id + '?' + q({ geom }), { timeout: 30000 }).catch(() => null); if (!j) return;
    const fs = j.features || []; if (!fs.length) return;
    chips.push([name, color]); parts.push(`${name} : ${fs.length}`);
    for (const f of fs) { const p = f.properties; for (const ring of C.outerRings(f.geometry)) items.push({ rings: [C.thin(ring)], color, text: `${name} · ${p.nom || p.sitename || p.nom_site || p.id_mnhn || ''}` }); }
  }));
  return { items, info: parts.length ? parts.join(' · ') : 'Aucun espace naturel protégé sur cette emprise.', chips };
}
async function loadHydro(box) {
  const pad = 0.03, bb = `${box.w - pad},${box.s - pad},${box.e + pad},${box.n + pad}`;
  const [st, pz] = await Promise.all([getJson(`https://hubeau.eaufrance.fr/api/v2/hydrometrie/referentiel/stations?bbox=${bb}&size=50&format=json`).catch(() => null), getJson(`https://hubeau.eaufrance.fr/api/v1/niveaux_nappes/stations?bbox=${bb}&size=50`).catch(() => null)]);
  const dist = (p) => Math.hypot(p.lon - box.cx, p.lat - box.cy);
  const stations = C.parseStations(st).sort((a, b) => dist(a) - dist(b)).slice(0, 8), piezo = C.parsePiezo(pz).sort((a, b) => dist(a) - dist(b)).slice(0, 12), items = [];
  await Promise.all(stations.map(async (s) => {
    const [h, qd] = await Promise.all(['H', 'Q'].map((g) => getJson(`https://hubeau.eaufrance.fr/api/v2/hydrometrie/observations_tr?code_entite=${s.code}&grandeur_hydro=${g}&size=1`).catch(() => null)));
    const oh = C.lastObs(h), oq = C.lastObs(qd);
    items.push({ lon: s.lon, lat: s.lat, color: [60, 150, 255], label: oh ? C.fmtObs(oh) : '', text: `${s.name} · hauteur ${C.fmtObs(oh)} · débit ${C.fmtObs(oq)}${oh?.date ? ' · ' + oh.date.slice(0, 16).replace('T', ' ') : ''}` });
  }));
  for (const p of piezo) items.push({ lon: p.lon, lat: p.lat, color: [30, 190, 190], text: `${p.name}${p.last ? ' · dernière mesure ' + p.last : ''}` });
  return { items, info: `stations hydrométriques (bleu, mesure temps réel) : ${stations.length} · points de suivi des nappes (turquoise) : ${piezo.length} · dans un rayon de 3 km autour des dalles` };
}
async function loadDpe(box) {
  const rows = []; let url = 'https://data.ademe.fr/data-fair/api/v1/datasets/dpe03existant/lines?' + q({ size: 200, geo_distance: `${box.cx}:${box.cy}:${Math.round(box.r)}`, select: 'etiquette_dpe,etiquette_ges,adresse_ban,_geopoint,annee_construction,type_batiment,conso_5_usages_par_m2_ep,surface_habitable_logement,date_etablissement_dpe' });
  let total = 0;
  for (let p = 0; p < 4 && url; p++) { const j = await getJson(url); total = total || j.total; rows.push(...j.results); url = j.next; }
  const list = C.parseDpe(rows), sh = C.dpeShares(list);
  const items = list.map((d) => ({ lon: d.lon, lat: d.lat, color: C.dpeColor(d.label), card: C.dpeCard(d), label: d.label, text: `DPE ${d.label} (GES ${d.ges || '?'}) · ${d.address}${d.year ? ' · construit en ' + d.year : ''}${d.conso ? ' · ' + Math.round(d.conso) + ' kWh/m²/an' : ''}` }));
  const bad = sh.filter(([k]) => 'FG'.includes(k)).reduce((t, [, n]) => t + n, 0);
  return { fgShare: list.length ? bad / list.length : NaN, items, info: `diagnostics affichés : ${L(list.length)} sur ${L(total)} dans le rayon · ${sh.filter(([, n]) => n).map(([k, n]) => `${k} : ${n}`).join(' · ')}${list.length ? ` · « passoires thermiques » (F, G) : ${Math.round((100 * bad) / list.length)} %` : ''}`, chips: Object.entries(C.DPE_COLOR).map(([k, c]) => [k, c]) };
}
async function loadPeople(box) {
  const [com, ent] = await Promise.all([getJson(`https://geo.api.gouv.fr/communes?${q({ lat: box.cy, lon: box.cx, fields: 'nom,population,surface,code' })}`).catch(() => null), getJson(`https://recherche-entreprises.api.gouv.fr/near_point?${q({ lat: box.cy, long: box.cx, radius: Math.min(5, Math.max(0.3, box.r / 1000)), per_page: 25 })}`).catch(() => null)]);
  const c = com?.[0], items = C.parseCompanies(ent).map((d) => ({ lon: d.lon, lat: d.lat, color: [255, 190, 60], text: `${d.name} · activité ${d.naf || '?'}${d.address ? ' · ' + d.address : ''}` }));
  const dens = c && c.surface > 0 ? c.population / (c.surface / 100) : NaN;
  return { items, info: (c ? `${c.nom} : ${L(c.population)} habitants, ${L(Math.round(dens))} hab./km² (densité communale) · ` : '') + `établissements proches (dont les sièges), tirés du répertoire SIRENE : ${items.length}` };
}
async function loadClc(box) {
  const j = await getJson('https://data.geopf.fr/wfs/ows?' + q({ service: 'WFS', version: '2.0.0', request: 'GetFeature', typeName: 'LANDCOVER.CLC18_FR:clc18_fr', outputFormat: 'application/json', srsName: 'EPSG:4326', count: 300, bbox: `${box.w},${box.s},${box.e},${box.n},EPSG:4326` }));
  const items = [], seen = new Set(), chips = new Map();
  for (const f of j.features || []) {
    if (seen.has(f.id)) continue; seen.add(f.id);
    const code = f.properties.code_18, col = C.clcColor(code), name = C.clcName(code); chips.set(name, col);
    for (const ring of C.outerRings(f.geometry)) items.push({ rings: [C.thin(ring)], color: col, text: `${name} (${code}) · ${Math.round(f.properties.area_ha)} ha` });
  }
  return { items, info: items.length ? `types d'occupation du sol : ${chips.size} (CORINE Land Cover 2018, polygones de 25 ha minimum : à comparer avec le nuage de points)` : 'Aucun polygone sur cette emprise.', chips: [...chips] };
}

export const SOURCES = [
  { id: 'dvf', label: 'Ventes immobilières (DVF)', load: loadDvf, point: true },
  { id: 'plu', label: 'Urbanisme (PLU)', load: loadPlu },
  { id: 'risk', label: 'Risques (Géorisques)', load: loadRisks, point: true },
  { id: 'heritage', label: 'Patrimoine protégé', load: loadHeritage, point: true },
  { id: 'nature', label: 'Nature protégée (Natura 2000, ZNIEFF)', load: loadNature },
  { id: 'hydro', label: 'Cours d\'eau et nappes (Hub\'Eau)', load: loadHydro, point: true },
  { id: 'dpe', label: 'Diagnostics énergétiques (DPE)', load: loadDpe, point: true },
  { id: 'people', label: 'Population et entreprises', load: loadPeople, point: true },
  { id: 'clc', label: 'Occupation du sol (CORINE)', load: loadClc },
];

// ---------- Sources supplémentaires ----------
async function overpassJson(data) {
  for (const u of OVERPASS) { try { return await getJson(u, { timeout: 35000, init: { method: 'POST', body: new URLSearchParams({ data }) } }); } catch { /* serveur suivant */ } }
  throw new Error('overpass');
}
const bb = (b) => `${b.s},${b.w},${b.n},${b.e}`;
const nm = (e, d) => e.tags?.name || d;
const count = (items, key) => items.reduce((m, i) => (m[i[key]] = (m[i[key]] || 0) + 1, m), {});

async function loadClimate(box) {
  const [air, arc] = await Promise.all([
    getJson(`https://air-quality-api.open-meteo.com/v1/air-quality?${q({ latitude: box.cy, longitude: box.cx, current: 'european_aqi,pm10,pm2_5,nitrogen_dioxide,ozone' })}`).catch(() => null),
    getJson(`https://archive-api.open-meteo.com/v1/archive?${q({ latitude: box.cy, longitude: box.cx, start_date: '2015-01-01', end_date: '2024-12-31', daily: 'temperature_2m_mean,temperature_2m_min,precipitation_sum,wind_speed_10m_max,wind_direction_10m_dominant', timezone: 'Europe/Paris' })}`, { timeout: 60000 }).catch(() => null),
  ]);
  const parts = [];
  if (air?.current) { const c = air.current; parts.push(`qualité de l'air : indice européen ${Math.round(c.european_aqi)} (${C.aqiLabel(c.european_aqi).toLowerCase()}) · PM10 ${c.pm10} · PM2,5 ${c.pm2_5} · NO₂ ${c.nitrogen_dioxide} · ozone ${c.ozone} µg/m³`); }
  if (arc?.daily) { const s = C.climateStats(arc.daily); parts.push(`climat ${arc.daily.time[0].slice(0, 4)}-${arc.daily.time[arc.daily.time.length - 1].slice(0, 4)} : ${s.tMean.toFixed(1)} °C en moyenne · ${Math.round(s.rain)} mm de pluie par an · ${Math.round(s.frost)} jours de gel par an · vent maximal quotidien moyen ${Math.round(s.windMean)} km/h, ${Math.round(s.windy)} jours par an à 50 km/h ou plus, dominant (${s.dominant})`); }
  return { items: [], info: parts.length ? parts.join(' · ') : 'Service indisponible pour le moment (réseau ou serveur public) : réessaie plus tard.' };
}
async function loadTransport(box) {
  const j = await overpassJson(`[out:json][timeout:25];(nwr["highway"="bus_stop"](${bb(box)});nwr["railway"~"^(station|halt|tram_stop)$"](${bb(box)});nwr["amenity"="charging_station"](${bb(box)}););out center tags 400;`);
  const items = [];
  for (const e of j.elements || []) { const k = C.classifyTransport(e.tags || {}), c = C.centerOf(e); if (!k || !c) continue; items.push({ lon: c[0], lat: c[1], kind: k, color: C.TRANSPORT[k][1], text: `${C.TRANSPORT[k][0]} · ${nm(e, '')}${e.tags.operator ? ' · ' + e.tags.operator : ''}`.replace(/ · $/, '') }); }
  const n = count(items, 'kind');
  return { items, info: items.length ? Object.entries(C.TRANSPORT).map(([k, [name]]) => `${name} : ${n[k] || 0}`).join(' · ') : 'Aucun arrêt ni borne recensé sur cette emprise.', chips: Object.values(C.TRANSPORT) };
}
async function loadEquip(box) {
  const j = await overpassJson(`[out:json][timeout:25];(nwr["amenity"~"^(school|kindergarten|college|university|library|hospital|clinic|doctors|pharmacy|dentist|marketplace|townhall|post_office|police|fire_station)$"](${bb(box)});nwr["shop"~"^(supermarket|bakery|convenience|butcher)$"](${bb(box)});nwr["leisure"~"^(sports_centre|swimming_pool|stadium|playground)$"](${bb(box)}););out center tags 500;`);
  const items = [];
  for (const e of j.elements || []) { const k = C.classifyEquip(e.tags || {}), c = C.centerOf(e); if (!k || !c) continue; items.push({ lon: c[0], lat: c[1], kind: k, d: C.distM(box.cx, box.cy, c[0], c[1]), color: C.EQUIP[k][1], text: `${C.EQUIP[k][0]} · ${nm(e, C.osmLabel(e.tags.amenity || e.tags.shop || e.tags.leisure))}` }); }
  items.sort((a, b) => a.d - b.d);
  const n = count(items, 'kind'), near = (k) => { const i = items.find((x) => x.kind === k); return i ? `${C.EQUIP[k][0]} : ${n[k]} (le plus proche du centre à ${L(Math.round(i.d))} m, soit ${C.walkMin(i.d)} min à pied)` : null; };
  return { items, info: items.length ? Object.keys(C.EQUIP).map(near).filter(Boolean).join(' · ') : 'Aucun équipement recensé sur cette emprise.', chips: Object.values(C.EQUIP) };
}
async function loadEnergy(box) {
  const j = await overpassJson(`[out:json][timeout:30];(way["power"~"^(line|minor_line)$"](${bb(box)});nwr["power"~"^(substation|generator|plant)$"](${bb(box)});way["man_made"="pipeline"]["substance"~"gas"](${bb(box)}););out geom tags 300;`);
  const items = [];
  for (const e of j.elements || []) {
    const k = C.classifyPower(e.tags || {}); if (!k) continue; const col = C.POWER[k][1];
    if (k === 'line' || k === 'gas') { const ln = C.lineOf(e); if (ln.length > 1) items.push({ rings: [C.thin(ln, 300)], kind: k, color: col, text: `${C.POWER[k][0]}${e.tags.voltage ? ' · ' + Math.round(+e.tags.voltage.split(';')[0] / 1000) + ' kV' : ''}${e.tags.operator ? ' · ' + e.tags.operator : ''}` }); }
    else { const c = C.centerOf(e) || (e.geometry && [e.geometry[0].lon, e.geometry[0].lat]); if (c) items.push({ lon: c[0], lat: c[1], kind: k, color: col, text: `${C.POWER[k][0]}${e.tags['generator:source'] ? ' · ' + e.tags['generator:source'] : ''}${nm(e, '') ? ' · ' + nm(e, '') : ''}` }); }
  }
  const n = count(items, 'kind');
  return { items, info: items.length ? Object.entries(C.POWER).map(([k, [name]]) => `${name} : ${n[k] || 0}`).join(' · ') : 'Aucun réseau recensé sur cette emprise.', chips: Object.values(C.POWER) };
}
async function loadSites(box) {
  const at = `${box.cx},${box.cy}`, rayon = Math.min(9500, Math.round(box.r * 1.05));
  const [ssp, icpe] = await Promise.all([getJson(`https://georisques.gouv.fr/api/v1/ssp?latlon=${at}&rayon=${rayon}&page_size=200`).catch(() => null), getJson(`https://georisques.gouv.fr/api/v1/installations_classees?latlon=${at}&rayon=${rayon}&page_size=200`).catch(() => null)]);
  const cas = C.parseCasias(ssp), ic = C.parseIcpe(icpe), items = [];
  for (const d of cas) items.push({ lon: d.lon, lat: d.lat, color: [150, 120, 90], text: `Ancien site industriel · ${d.name}${d.status ? ' · ' + d.status.toLowerCase() : ''}${d.address ? ' · ' + d.address : ''}` });
  for (const d of ic) items.push({ lon: d.lon, lat: d.lat, color: d.seveso ? [235, 50, 60] : [250, 130, 50], text: `Installation classée (ICPE) · ${d.name}${d.seveso ? ' · Seveso ' + d.seveso : ''}${d.address ? ' · ' + d.address : ''}` });
  const sev = ic.filter((d) => d.seveso).length;
  return { items, info: `anciens sites industriels et activités de service (marron) : ${cas.length} · installations classées (orange) : ${ic.length}${sev ? ` dont ${sev} Seveso (rouge)` : ''}`, chips: [['Ancien site industriel', [150, 120, 90]], ['Installation classée', [250, 130, 50]]] };
}
async function loadSup(box) {
  const j = await getJson('https://apicarto.ign.fr/api/gpu/assiette-sup-s?' + q({ geom: JSON.stringify(C.bboxPolygon([box.w, box.s, box.e, box.n])) }));
  const items = [], seen = new Set(), kinds = new Map();
  for (const f of j.features || []) {
    if (seen.has(f.id)) continue; seen.add(f.id);
    const p = f.properties, t = p.suptype || p.categorie || ''; kinds.set(C.supName(t.toUpperCase()), C.supColor(t.toUpperCase()));
    for (const ring of C.outerRings(f.geometry)) items.push({ rings: [C.thin(ring)], color: C.supColor(t.toUpperCase()), text: `${C.supName(t.toUpperCase())} · ${p.nomsuplitt || p.nomgen || p.libelle || ''}`.replace(/ · $/, '') });
  }
  return { items, info: items.length ? `servitudes d'utilité publique : ${items.length} (abords de monuments, sites classés, risques, réseaux)` : 'Aucune servitude numérisée sur cette emprise.', chips: [...kinds] };
}
async function loadArcheo(box) {
  const j = await overpassJson(`[out:json][timeout:25];(nwr["historic"~"^(archaeological_site|ruins|megalith|castle|fort|tomb|wayside_cross|monument)$"](${bb(box)}););out center tags 300;`);
  const items = [];
  for (const e of j.elements || []) { const c = C.centerOf(e); if (!c) continue; const t = e.tags || {}; items.push({ lon: c[0], lat: c[1], color: t.historic === 'archaeological_site' || t.historic === 'megalith' ? [230, 110, 60] : [200, 170, 110], text: `${t.historic === 'archaeological_site' ? 'Site archéologique' : t.historic === 'ruins' ? 'Ruines' : 'Patrimoine historique'} · ${nm(e, C.osmLabel(t.historic))}` }); }
  const arch = items.filter((i) => /archéologique/.test(i.text)).length;
  return { items, info: items.length ? `sites historiques : ${items.length} dont sites archéologiques : ${arch} (OpenStreetMap)` : 'Aucun site historique recensé sur cette emprise.' };
}
SOURCES.push(
  { id: 'climate', label: 'Climat et qualité de l\'air', load: loadClimate },
  { id: 'transport', label: 'Transports et bornes de recharge', load: loadTransport, point: true },
  { id: 'equip', label: 'Équipements (écoles, santé, commerces, sport)', load: loadEquip, point: true },
  { id: 'energy', label: 'Réseaux et production d\'énergie', load: loadEnergy },
  { id: 'sites', label: 'Sols pollués et sites industriels', load: loadSites, point: true },
  { id: 'sup', label: 'Servitudes et sites protégés', load: loadSup },
  { id: 'archeo', label: 'Archéologie et sites historiques', load: loadArcheo, point: true },
);

// ---------- Élections (Ministère de l'Intérieur) : résultats de la commune ----------
const TAB = 'https://tabular-api.data.gouv.fr/api/resources';
const PRES_T1 = 'https://static.data.gouv.fr/resources/resultats-du-premier-tour-de-lelection-presidentielle-2022-par-commune-et-par-departement/20220413-153144/04-resultats-par-commune.csv';
const communes = new Map();
async function communeOf(box) {
  const k = `${box.cx.toFixed(3)},${box.cy.toFixed(3)}`;
  if (!communes.has(k)) { const j = await getJson(`https://geo.api.gouv.fr/communes?${q({ lat: box.cy, lon: box.cx, fields: 'nom,code' })}`); communes.set(k, j[0] || null); }
  const c = communes.get(k); if (!c) throw new Error('commune');
  return c;
}
const splitCode = (code) => (/^97|^98/.test(code) ? [code.slice(0, 3), code.slice(3)] : [code.slice(0, 2), code.slice(2)]);
async function rangeText(url, a, b) {
  const r = await fetch(url, { headers: { Range: `bytes=${a}-${b}` }, signal: AbortSignal.timeout(30000) });
  if (r.status !== 206) throw new Error(`HTTP ${r.status}`); // un 200 renverrait tout le fichier
  let size = +(r.headers.get('content-range') || '').split('/')[1] || 0;
  if (!size) { const h = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(15000) }); size = +h.headers.get('content-length') || 0; }
  return { text: await r.text(), size };
}
// Recherche dichotomique dans un grand CSV trié par (département, commune) : quelques petites requêtes Range au lieu de 100 Mo
async function presRange(url, dep, com) {
  const head = await rangeText(url, 0, 1500), header = C.parseCsvLine(head.text.split('\n')[0]), h = Object.fromEntries(header.map((n, i) => [n, i]));
  let lo = 0, hi = head.size;
  while (hi - lo > 20000) {
    const mid = Math.floor((lo + hi) / 2), t = (await rangeText(url, mid, mid + 3000)).text, line = t.split('\n')[1];
    const cols = line ? C.parseCsvLine(line) : null;
    if (!cols || cols.length < header.length) { hi = mid; continue; }
    if (C.cmpKey(C.voteKey(cols, h), [dep, com]) < 0) lo = mid; else hi = mid;
  }
  const chunk = (await rangeText(url, lo, Math.min(head.size - 1, hi + 9000))).text.split('\n').slice(1);
  return C.parsePresCommune(chunk, header, dep, com);
}
let tabPartial = false; // vrai si la dernière lecture a été coupée avant la fin
async function tabular(rid, filters) {
  const rows = []; tabPartial = false;
  for (let page = 1; page <= 6; page++) {
    const j = await getJson(`${TAB}/${rid}/data/?${q({ ...filters, page_size: 200, page })}`);
    rows.push(...(j.data || [])); if (rows.length >= (j.meta?.total || 0)) break;
    if (page === 6) tabPartial = true;
  }
  return rows;
}
const electionSource = (id, label, fetchResult, legislative) => ({
  id, label, listOnly: true,
  async load(box) {
    tabPartial = false;
    const com = await communeOf(box), res = await fetchResult(com.code);
    if (!res || !res.cands.length) return { items: [], info: `${com.nom} : résultats indisponibles pour cette commune` };
    const sh = C.shares(res), pc = (v) => (Number.isFinite(v) ? v.toFixed(1).replace('.', ',') : '—'), part = res.inscrits ? (100 * res.votants) / res.inscrits : NaN, blank = res.votants ? (100 * (res.blancs + res.nuls)) / res.votants : NaN;
    const items = sh.slice(0, 12).map((c) => ({ lon: box.cx, lat: box.cy, color: legislative ? C.blocColor(c.nuance) : C.presColor(c.nom), text: `${c.name}${c.nuance ? ` (${c.nuance})` : ''} · ${c.pct.toFixed(1).replace('.', ',')} % · ${L(c.voix)} voix${c.elu ? ' · élu(e)' : ''}` }));
    const used = legislative ? [...new Set(sh.filter((c) => c.pct >= 2).map((c) => C.blocOf(c.nuance)))].map((b) => C.BLOCS[b]) : [];
    return { items, info: `${com.nom} (${com.code}) · inscrits ${L(res.inscrits)} · participation ${pc(part)} % · blancs et nuls ${pc(blank)} %${tabPartial ? ' · résultats partiels : commune très grande' : ''}${legislative ? ' · une commune peut couvrir plusieurs circonscriptions : les candidats de toutes sont listés' : ''}`, chips: used };
  },
});
SOURCES.push(
  electionSource('pres1', 'Présidentielle 2022 · 1er tour (commune)', async (code) => { const [d, c] = splitCode(code); return presRange(PRES_T1, d, c); }),
  electionSource('pres2', 'Présidentielle 2022 · 2nd tour (commune)', async (code) => {
    const [d, c] = splitCode(code); if (!/^\d+$/.test(d) || !/^\d+$/.test(c)) return null;
    const res = C.aggregatePresBureaux(await tabular('4dfd05a9-094e-4043-8a19-43b6b6bbe086', { 'Code du département__exact': +d, 'Code de la commune__exact': +c }));
    // le fichier de l'API ne contient que le premier candidat de chaque ligne ; au second tour il n'y en a que deux
    if (res.cands.length === 1 && res.cands[0].nom === 'MACRON') res.cands.push({ name: 'Marine LE PEN', nom: 'LE PEN', voix: Math.max(0, res.exprimes - res.cands[0].voix) });
    return res;
  }),
  electionSource('leg1', 'Législatives 2024 · 1er tour (commune)', async (code) => C.aggregateLegislatives(await tabular('6813fb28-7ec0-42ff-a528-2bc3d82d7dcd', { 'Code commune__exact': code })), true),
  electionSource('leg2', 'Législatives 2024 · 2nd tour (commune)', async (code) => C.aggregateLegislatives(await tabular('5a8088fd-8168-402a-9f40-c48daab88cd1', { 'Code commune__exact': code })), true),
);

// ---------- État et rendu ----------
const data = new Map(); // id → { items, info, ... , for: store }
const prepared = new WeakMap(); // item → { x, y, path } relatifs à l'origine, et sol utilisé

function prep(it) {
  const s = state.store, g = state.ground; if (!s) return null;
  let p = prepared.get(it);
  if (p && p.g === g) return p;
  const [ox, oy] = s.origin, rel = ([lon, lat]) => { const [X, Y] = toL93.forward([lon, lat]); return [X - ox, Y - oy]; }, zAt = (x, y) => (g ? groundZ(g, x, y) : 0);
  if (it.rings) { p = { g, path: it.rings[0].map((c) => { const [x, y] = rel(c); return [x, y, zAt(x, y) + 0.8]; }) }; const m = C.centroid(p.path); p.c = [m[0], m[1], zAt(m[0], m[1])]; }
  else { const [x, y] = rel([it.lon, it.lat]); p = { g, c: [x, y, zAt(x, y)] }; }
  prepared.set(it, p); return p;
}

function layers(k) {
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1], out = [];
  for (const [id, d] of data) {
    if (!$(`od-${id}`)?.checked || d.for !== state.store || !d.items?.length || SOURCES.find((s) => s.id === id)?.listOnly) continue;
    const shown = vis(d), pts = shown.filter((i) => !i.rings), polys = shown.filter((i) => i.rings);
    if (polys.length) out.push(new PathLayer({ id: `od-${id}-p`, data: polys, getPath: (i) => prep(i).path, getColor: (i) => [...i.color, 235], widthUnits: 'pixels', getWidth: 2.5, modelMatrix: m, parameters: { depthCompare: 'always' }, updateTriggers: { getPath: [state.ground] } }));
    if (pts.length) {
      out.push(new ScatterplotLayer({ id: `od-${id}-s`, data: pts, getPosition: (i) => { const c = prep(i).c; return [c[0], c[1], c[2] + 4]; }, getFillColor: (i) => [...i.color, 240], getLineColor: [255, 255, 255, 255], stroked: true, lineWidthUnits: 'pixels', getLineWidth: 1.5, radiusUnits: 'pixels', getRadius: 7, modelMatrix: m, parameters: { depthCompare: 'always' }, updateTriggers: { getPosition: [state.ground] } }));
      const lab = pts.filter((i) => i.label);
      if (lab.length && lab.length <= 80) out.push(new TextLayer({ id: `od-${id}-t`, data: lab, getPosition: (i) => { const c = prep(i).c; return [c[0], c[1], c[2] + 4]; }, getText: (i) => i.label, getSize: 12, sizeUnits: 'pixels', getColor: [255, 255, 255], background: true, getBackgroundColor: (i) => [...i.color.map((v) => Math.round(v * 0.55)), 225], backgroundPadding: [4, 2], getPixelOffset: [0, -18], fontFamily: 'system-ui, sans-serif', fontWeight: 700, characterSet: 'auto', modelMatrix: m, parameters: { depthCompare: 'always' }, updateTriggers: { getPosition: [state.ground] } }));
    }
  }
  return out;
}

const box = (id) => $(`od-${id}-box`);
// Éléments affichés d'une source : tous, ou ceux qui passent le filtre de l'utilisateur (ventes DVF)
const vis = (d) => (d.pred ? d.items.filter(d.pred) : d.items);
// Couleur d'accent de chaque source (bande de la carte et pastille)
const ACCENT = { dvf: '255,176,60', plu: '90,169,255', risk: '240,80,90', heritage: '190,120,230', nature: '70,200,120', hydro: '60,150,255', dpe: '255,140,50', people: '255,200,70', clc: '120,200,90', climate: '80,200,220', transport: '40,190,170', equip: '240,110,170', energy: '250,210,60', sites: '170,140,110', sup: '130,130,240', archeo: '200,150,90' };
const readableOn = (rgb) => (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] > 150 ? '#10131a' : '#fff');
const SEP = ' · ';

// Texte de synthèse → tuiles « valeur / légende » (« 128 ventes », « cavités : 12 », « densité : … »)
function statTile(part) {
  const el = document.createElement('span'); el.className = 'od-stat';
  let m = part.match(/^(.{1,40})\s*:\s+(.+)$/), val, lab;
  if (m) { lab = m[1].trim(); val = m[2]; }
  else if ((m = part.match(/^(\d[\d\s\u202f\u00a0.,]*)\s+(\S.*)$/))) { val = m[1].trim(); lab = m[2]; }
  if (val && val.length <= 26) { const b = document.createElement('b'); b.textContent = val; const s = document.createElement('small'); s.textContent = lab; el.append(b, s); }
  else if (lab && /,\s/.test(val) && val.split(/,\s+/).length <= 12 && val.split(/,\s+/).every((x) => x.length <= 28)) { // liste (« risques recensés : a, b, c ») : une pastille par élément
    el.classList.add('od-note', 'od-pills'); const h = document.createElement('small'); h.textContent = lab; el.append(h);
    const w = document.createElement('div'); for (const x of val.split(/,\s+/).slice(0, 12)) { const p = document.createElement('span'); p.textContent = x; w.append(p); } el.append(w);
  }
  else { el.classList.add('od-note'); el.textContent = part; }
  return el;
}
// État d'une source : 'loading', 'error', 'empty' (message seul) ou 'ok' (tuiles de synthèse)
function setStatus(holder, kind, text) {
  const info = holder.querySelector('.od-info'), stats = holder.querySelector('.od-stats');
  holder.dataset.state = kind; stats.replaceChildren(); info.textContent = '';
  if (kind === 'ok') for (const p of tr(text).split(SEP).map((s) => s.trim()).filter(Boolean)) stats.append(statTile(p));
  else info.textContent = tr(text);
}
function rowFor(src, it, d) {
  const li = document.createElement('li'); li.className = 'od-row'; li.style.setProperty('--c', `rgb(${it.color})`);
  const parts = tr(it.text).split(SEP), main = document.createElement('div'); main.className = 'od-main';
  if (it.label && it.label.length <= 8) { const tag = document.createElement('span'); tag.className = 'od-tag'; tag.textContent = it.label; tag.style.background = `rgb(${it.color})`; tag.style.color = readableOn(it.color); main.append(tag); }
  const title = document.createElement('span'); title.className = 'od-title'; title.textContent = parts[0]; main.append(title);
  li.append(main);
  if (parts.length > 1) { const meta = document.createElement('div'); meta.className = 'od-meta'; for (const p of parts.slice(1)) { const s = document.createElement('span'); s.textContent = p; meta.append(s); } li.append(meta); }
  if (it.card) { const b = document.createElement('button'); b.type = 'button'; b.className = 'od-detail'; b.textContent = tr('Détails'); b.onclick = (e) => { e.stopPropagation(); openCard(it.card); }; b.onkeydown = (e) => e.stopPropagation(); main.append(b); }
  if (it.dvf) { const b = document.createElement('button'); b.type = 'button'; b.className = 'od-detail'; b.textContent = tr('Détails'); b.title = tr('Surface, pièces, parcelles et lien vers la source DVF'); b.onclick = (e) => { e.stopPropagation(); openDvf(it.dvf, { median: d?.summary?.median, store: state.store }); }; b.onkeydown = (e) => e.stopPropagation(); main.append(b); }
  if (!src.listOnly) {
    li.title = tr('Centrer la vue ici'); li.tabIndex = 0; li.setAttribute('role', 'button');
    const go = () => { const p = prep(it); if (p) focusView({ x: p.c[0], y: p.c[1], z: p.c[2] }); };
    li.onclick = go; li.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
  } else li.classList.add('od-static');
  return li;
}
// Filtres des ventes (type, prix, surface, pièces) et graphique du prix au m² par année
const TYPES = [['', 'Tous les types'], ['Maison', 'Maison'], ['Appartement', 'Appartement'], ['Terrain', 'Terrain seul']];
function dvfControls(holder, src, d, items) {
  let bar = holder.querySelector('.od-filters');
  if (!bar) {
    bar = document.createElement('div'); bar.className = 'od-filters';
    const sel = document.createElement('select'); sel.className = 'f-type'; sel.setAttribute('aria-label', tr('Type de bien'));
    for (const [v, l] of TYPES) sel.append(new Option(tr(l), v));
    bar.append(sel);
    for (const [k, ph, lab] of [['pmin', 'Prix min €', 'Prix minimum'], ['pmax', 'Prix max €', 'Prix maximum'], ['smin', 'm² min', 'Surface bâtie minimale'], ['rmin', 'Pièces min', 'Nombre de pièces minimal']]) {
      const i = document.createElement('input'); i.type = 'number'; i.min = '0'; i.inputMode = 'numeric'; i.className = 'f-' + k; i.placeholder = tr(ph); i.setAttribute('aria-label', tr(lab)); bar.append(i);
    }
    const reset = document.createElement('button'); reset.type = 'button'; reset.className = 'f-reset'; reset.textContent = tr('Effacer les filtres'); bar.append(reset);
    const apply = () => {
      const f = { type: sel.value }; for (const k of ['pmin', 'pmax', 'smin', 'rmin']) f[k] = bar.querySelector('.f-' + k).value;
      const active = Object.values(f).some((v) => v !== ''); d.pred = active ? C.dvfFilter(f) : null; reset.hidden = !active;
      renderList(src, d); hooks.refresh();
    };
    bar.oninput = apply; reset.onclick = () => { sel.value = ''; for (const i of bar.querySelectorAll('input')) i.value = ''; apply(); };
    reset.hidden = true; holder.querySelector('.od-stats').after(bar);
    const ch = document.createElement('div'); ch.className = 'od-chart'; bar.after(ch);
  }
  const ch = holder.querySelector('.od-chart'), yrs = C.dvfByYear(items.map((i) => i.dvf).filter(Boolean), 2);
  ch.replaceChildren(); ch.hidden = yrs.length < 2; if (yrs.length < 2) return;
  const max = Math.max(...yrs.map((y) => y.median)), cap = document.createElement('small'); cap.textContent = tr('Prix médian au m² par année');
  const row = document.createElement('div'); row.className = 'od-bars';
  for (const y of yrs) {
    const c = document.createElement('div'); c.className = 'od-bar'; c.title = `${y.year} : ${L(Math.round(y.median))} €/m² (${y.n} ${tr('ventes')})`;
    const v = document.createElement('b'); v.textContent = L(Math.round(y.median)); const bar_ = document.createElement('i'); bar_.style.height = `${Math.max(6, Math.round((100 * y.median) / max))}%`;
    const l = document.createElement('span'); l.textContent = y.year; c.append(v, bar_, l); row.append(c);
  }
  ch.append(cap, row);
}

const PAGE = 12, CAP = 150;
// Une source sans élément mais avec une synthèse (climat, énergie…) reste affichée en tuiles ; « Aucun… » / « Pas de… » est un message vide
const kindOf = (d) => (d.items?.length || (d.info && !/^(aucun|aucune|pas de)\b/i.test(d.info)) ? 'ok' : 'empty');
function renderList(src, d, all = false) {
  const holder = box(src.id), ul = holder.querySelector('.od-rows'); ul.replaceChildren();
  const items = vis(d), rows = items.slice(0, all ? CAP : PAGE);
  for (const it of rows) ul.append(rowFor(src, it, d));
  const more = holder.querySelector('.od-more'), rest = items.length - rows.length;
  more.hidden = rest <= 0 && !(all && items.length > PAGE);
  if (!more.hidden) { more.textContent = rest > 0 ? `${tr('Afficher plus')} (${Math.min(items.length, CAP)} / ${items.length})` : tr('Réduire la liste'); more.onclick = () => renderList(src, d, rest > 0); }
  const badge = $(`od-${src.id}`).closest('.od-src').querySelector('.od-badge'); badge.hidden = false; badge.textContent = items.length ? (items.length > 999 ? '999+' : items.length) : '0'; badge.classList.toggle('zero', !items.length);
  if (src.id === 'dvf') dvfControls(holder, src, d, items);
  const leg = holder.querySelector('.od-legend'); leg.replaceChildren();
  if (d.gradient) { const g = document.createElement('div'); g.className = 'legend-bar'; g.style.background = d.gradient; const s = document.createElement('small'); s.className = 'od-range'; s.textContent = d.legend.join(' → '); leg.append(g, s); }
  for (const [name, c] of d.chips || []) { const sp = document.createElement('span'); sp.className = 'od-chip'; const i = document.createElement('i'); i.style.background = `rgb(${c})`; sp.append(i, document.createTextNode(tr(name))); leg.append(sp); }
}

async function toggle(src) {
  const on = $(`od-${src.id}`).checked, b = box(src.id), card = b.closest('.od-src');
  b.hidden = !on; card.classList.toggle('on', on);
  if (!on) { hooks.refresh(); return; }
  if (data.get(src.id)?.for === state.store) { setStatus(b, kindOf(data.get(src.id)), data.get(src.id).info); renderList(src, data.get(src.id)); hooks.refresh(); return; }
  const bx = sceneBox(); if (!bx || !state.store) { setStatus(b, 'empty', 'Charge d\'abord une dalle.'); return; }
  setStatus(b, 'loading', 'Chargement…');
  const token = state.loadToken, store = state.store;
  try {
    const d = await src.load(bx);
    if (token !== state.loadToken) return;
    data.set(src.id, { ...d, for: store }); setStatus(b, kindOf(d), d.info); renderList(src, data.get(src.id)); hooks.refresh();
  } catch (e) { console.warn(src.id, e); if (token === state.loadToken) setStatus(b, 'error', 'Service indisponible pour le moment (réseau ou serveur public) : réessaie plus tard.'); }
}

// Charge une couche sans l'afficher (fiche adresse) ; renvoie ses données ou null
const inflight = new Map(); // `${id}` → promesse en cours (pour la scène courante)
export function ensureData(id) {
  const key = id; if (inflight.has(key) && inflight.get(key).store === state.store) return inflight.get(key).p;
  const p = ensureData1(id).finally(() => { if (inflight.get(key)?.p === p) inflight.delete(key); });
  inflight.set(key, { p, store: state.store }); return p;
}
async function ensureData1(id) {
  const src = SOURCES.find((s) => s.id === id), cur = data.get(id);
  if (!src || !state.store) return null;
  if (cur?.for === state.store) return cur;
  const bx = sceneBox(), store = state.store, token = state.loadToken;
  if (!bx) return null;
  try { const r = await src.load(bx); if (token !== state.loadToken) return null; data.set(id, { ...r, for: store }); return data.get(id); } catch { return null; }
}
export const sourceLabel = (id) => SOURCES.find((s) => s.id === id)?.label || id;

export function resetOpenData() {
  data.clear();
  for (const s of SOURCES) { const c = $(`od-${s.id}`); if (c) { c.checked = false; box(s.id).hidden = true; const card = c.closest('.od-src'); card.classList.remove('on'); card.querySelector('.od-badge').hidden = true; } }
}

export function initOpenData() {
  const host = $('od-list'); if (!host) return;
  hooks.layerProviders.push(layers);
  for (const src of SOURCES) {
    const wrap = document.createElement('div'); wrap.className = 'od-src';
    wrap.style.setProperty('--ac', `rgb(${ACCENT[src.id] || '90,169,255'})`);
    wrap.innerHTML = `<label class="check od-head"><input id="od-${src.id}" type="checkbox"><span class="od-name"></span><em class="od-badge" hidden></em></label><div id="od-${src.id}-box" hidden data-state="empty"><small class="od-info" role="status" aria-live="polite"></small><div class="od-stats"></div><div class="od-legend"></div><ul class="od-rows"></ul><button type="button" class="od-more" hidden></button></div>`;
    wrap.querySelector('.od-name').textContent = src.label;
    host.append(wrap);
    $(`od-${src.id}`).onchange = () => toggle(src);
  }
}
