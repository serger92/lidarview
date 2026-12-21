// Données ouvertes : normalisation des réponses des services publics (DVF, GPU, Géorisques, ADEME, Hub'Eau, SIRENE, CLC…). Logique pure, sans réseau.

const num = (v) => (v == null || v === '' ? NaN : +v);

// Rampe de couleurs : t dans [0,1]
export function ramp(stops, t) {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
  return stops[i].map((v, j) => Math.round(v + (stops[i + 1][j] - v) * f));
}
const PRICE = [[60, 120, 220], [80, 200, 160], [250, 220, 70], [240, 130, 60], [220, 50, 60]];
export const priceColor = (ppm2) => ramp(PRICE, (ppm2 - 1500) / 7500); // 1 500 €/m² → bleu ; 9 000 €/m² → rouge

// ---------- DVF (demandes de valeurs foncières) ----------
// Les lignes DVF sont un enregistrement par local ou par parcelle : on regroupe par mutation et on ne garde que les ventes localisées.
export function groupDvf(rows) {
  const by = new Map();
  for (const r of rows) {
    if (r.nature_mutation !== 'Vente' || !Number.isFinite(num(r.longitude)) || !Number.isFinite(num(r.latitude))) continue;
    let m = by.get(r.id_mutation);
    if (!m) by.set(r.id_mutation, m = { id: r.id_mutation, date: r.date_mutation, value: num(r.valeur_fonciere), lon: num(r.longitude), lat: num(r.latitude), address: [r.adresse_numero, r.adresse_nom_voie].filter(Boolean).join(' '), types: new Set(), built: 0, land: 0, seen: new Set(), locals: [], lands: [], parcels: new Set(), lots: r.nombre_lots, commune: r.nom_commune, cp: r.code_postal, res: r._res, resTitle: r._rt });
    const key = `${r.id_parcelle}|${r.type_local}|${r.surface_reelle_bati}|${r.lot1_numero}`; if (m.seen.has(key)) continue; m.seen.add(key);
    if (r.type_local) m.types.add(r.type_local);
    if (r.id_parcelle) m.parcels.add(r.id_parcelle);
    if (r.type_local) m.locals.push({ type: r.type_local, surface: num(r.surface_reelle_bati) || 0, rooms: num(r.nombre_pieces_principales) || 0, carrez: [1, 2, 3, 4, 5].map((i) => num(r['lot' + i + '_surface_carrez'])).filter((v) => v > 0) });
    else if (num(r.surface_terrain) > 0) m.lands.push({ nature: r.nature_culture || 'Terrain', surface: num(r.surface_terrain) });
    if (['Maison', 'Appartement'].includes(r.type_local)) m.built += num(r.surface_reelle_bati) || 0;
    m.land += num(r.surface_terrain) || 0;
  }
  return [...by.values()].filter((m) => m.value > 0).map((m) => {
    const hab = m.types.has('Maison') || m.types.has('Appartement'), ppm2 = hab && m.built > 8 ? m.value / m.built : NaN;
    return { id: m.id, date: m.date, value: m.value, lon: m.lon, lat: m.lat, address: m.address, type: [...m.types].join(' + ') || 'Terrain', built: m.built, land: m.land, ppm2, detail: { type: [...m.types].join(' + ') || 'Terrain', rooms: Math.max(0, ...m.locals.map((l) => l.rooms)), id: m.id, date: m.date, value: m.value, address: m.address, commune: m.commune, cp: m.cp, locals: m.locals, lands: m.lands, parcels: [...m.parcels], lots: m.lots, res: m.res, resTitle: m.resTitle, lon: m.lon, lat: m.lat, built: m.built, land: m.land, ppm2 } };
  }).sort((a, b) => (a.date < b.date ? 1 : -1));
}
// Filtre des ventes : type (sous-chaîne du type), prix min/max (€), surface bâtie min (m²) et pièces min ; champ vide = pas de contrainte
export function dvfFilter(f = {}) {
  const num_ = (v) => (v === '' || v == null ? NaN : Number(v));
  const type = f.type || '', pmin = num_(f.pmin), pmax = num_(f.pmax), smin = num_(f.smin), rmin = num_(f.rmin);
  return (it) => {
    const d = it.dvf; if (!d) return true;
    if (type && !(type === 'Terrain' ? d.type === 'Terrain' : d.type.includes(type))) return false;
    if (pmin > 0 && d.value < pmin) return false;
    if (pmax > 0 && d.value > pmax) return false;
    if (smin > 0 && !(d.built >= smin)) return false;
    if (rmin > 0 && !(d.rooms >= rmin)) return false;
    return true;
  };
}
export function dvfSummary(list) {
  const p = list.map((m) => m.ppm2).filter(Number.isFinite).sort((a, b) => a - b);
  if (!p.length) return { n: list.length, median: NaN, q1: NaN, q3: NaN, nPpm: 0 };
  const q = (f) => p[Math.min(p.length - 1, Math.floor(f * p.length))];
  return { n: list.length, median: q(0.5), q1: q(0.25), q3: q(0.75), nPpm: p.length };
}

// ---------- Urbanisme (GPU) ----------
export const ZONE_COLOR = { U: [230, 70, 70], AU: [245, 150, 50], A: [235, 215, 70], N: [70, 175, 90] };
export const ZONE_NAME = { U: 'Zone urbaine', AU: 'Zone à urbaniser', A: 'Zone agricole', N: 'Zone naturelle et forestière' };
export const zoneColor = (t) => ZONE_COLOR[t] || [150, 150, 170];

// ---------- Occupation du sol (CORINE Land Cover) ----------
const CLC = { 111: 'Tissu urbain continu', 112: 'Tissu urbain discontinu', 121: 'Zones industrielles et commerciales', 122: 'Réseaux routier et ferroviaire', 123: 'Zones portuaires', 124: 'Aéroports', 131: 'Extraction de matériaux', 132: 'Décharges', 133: 'Chantiers', 141: 'Espaces verts urbains', 142: 'Équipements sportifs et de loisirs', 211: 'Terres arables', 212: 'Terres arables irriguées', 213: 'Rizières', 221: 'Vignobles', 222: 'Vergers', 223: 'Oliveraies', 231: 'Prairies', 241: 'Cultures annuelles et pérennes', 242: 'Systèmes culturaux complexes', 243: 'Agriculture et végétation naturelle', 244: 'Agro-forêts', 311: 'Forêts de feuillus', 312: 'Forêts de conifères', 313: 'Forêts mélangées', 321: 'Pelouses et pâturages naturels', 322: 'Landes et broussailles', 323: 'Végétation sclérophylle', 324: 'Forêt et végétation arbustive en mutation', 331: 'Plages et dunes', 332: 'Roches nues', 333: 'Végétation clairsemée', 334: 'Zones incendiées', 335: 'Glaciers et neiges éternelles', 411: 'Marais intérieurs', 412: 'Tourbières', 421: 'Marais maritimes', 422: 'Marais salants', 423: 'Zones intertidales', 511: 'Cours et voies d\'eau', 512: 'Plans d\'eau', 521: 'Lagunes littorales', 522: 'Estuaires', 523: 'Mers et océans' };
export const clcName = (code) => CLC[+code] || `Code ${code}`;
export const clcColor = (code) => { const g = Math.floor(+code / 100); return g === 1 ? [225, 80, 80] : g === 2 ? [240, 210, 90] : g === 3 ? [60, 150, 80] : g === 4 ? [120, 190, 200] : g === 5 ? [70, 130, 230] : [150, 150, 150]; };

// ---------- DPE (ADEME) ----------
export const DPE_COLOR = { A: [0, 156, 109], B: [82, 177, 83], C: [120, 189, 118], D: [244, 231, 15], E: [240, 181, 15], F: [235, 130, 53], G: [216, 29, 31] };
export const dpeColor = (l) => DPE_COLOR[l] || [150, 150, 150];
export function parseDpe(rows) {
  const out = [];
  for (const r of rows) {
    const [lat, lon] = String(r._geopoint || '').split(',').map(Number);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !DPE_COLOR[r.etiquette_dpe]) continue;
    out.push({ lon, lat, label: r.etiquette_dpe, ges: r.etiquette_ges, address: r.adresse_ban || '', year: r.annee_construction, kind: r.type_batiment, conso: r.conso_5_usages_par_m2_ep, surface: r.surface_habitable_logement, date: r.date_etablissement_dpe });
  }
  return out;
}
export function dpeShares(list) {
  const c = {}; for (const d of list) c[d.label] = (c[d.label] || 0) + 1;
  return Object.keys(DPE_COLOR).map((k) => [k, c[k] || 0]);
}

// ---------- Géorisques ----------
export function parseGeorisquesPoints(json, kind) {
  return (json?.data || []).filter((d) => Number.isFinite(num(d.longitude)) && Number.isFinite(num(d.latitude))).map((d) => ({
    lon: +d.longitude, lat: +d.latitude, kind, id: d.identifiant,
    text: kind === 'cavite' ? `${d.nom || 'Cavité'} (${d.type || 'indéterminé'})` : `${d.type || 'Mouvement de terrain'}${d.date_debut ? ' · ' + d.date_debut : ''}`,
  }));
}
export const RGA = { 1: 'Exposition faible', 2: 'Exposition moyenne', 3: 'Exposition forte' };

// ---------- Hub'Eau ----------
export function parseStations(json) {
  return (json?.data || []).filter((s) => Number.isFinite(num(s.longitude_station)) && Number.isFinite(num(s.latitude_station))).map((s) => ({ lon: +s.longitude_station, lat: +s.latitude_station, code: s.code_station, site: s.code_site, name: s.libelle_station || s.libelle_site }));
}
export function parsePiezo(json) {
  return (json?.data || []).filter((s) => Number.isFinite(num(s.x)) && Number.isFinite(num(s.y))).map((s) => ({ lon: +s.x, lat: +s.y, code: s.code_bss, name: `Nappe · ${s.nom_commune || s.code_bss}`, last: s.date_fin_mesure }));
}
export function lastObs(json) { const o = json?.data?.[0]; return o ? { value: o.resultat_obs, date: o.date_obs, grandeur: o.grandeur_hydro } : null; }
// H en mm → m ; Q en l/s → m³/s
export function fmtObs(o) { if (!o) return 'pas de mesure récente'; return o.grandeur === 'H' ? `${(o.value / 1000).toFixed(2)} m` : `${(o.value / 1000).toFixed(2)} m³/s`; }

// ---------- SIRENE (recherche d'entreprises) ----------
export function parseCompanies(json) {
  const out = [];
  for (const c of json?.results || []) for (const e of c.matching_etablissements || []) {
    const lat = num(e.latitude), lon = num(e.longitude); if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    out.push({ lon, lat, name: c.nom_complet, naf: e.activite_principale || c.activite_principale, address: e.adresse || '', size: c.tranche_effectif_salarie });
  }
  return out;
}

// ---------- Patrimoine (OpenStreetMap, balise heritage) ----------
export function parseHeritage(json) {
  return (json?.elements || []).map((e) => ({ lon: e.lon ?? e.center?.lon, lat: e.lat ?? e.center?.lat, name: e.tags?.name || e.tags?.['heritage:name'] || 'Élément protégé', level: e.tags?.heritage, ref: e.tags?.['ref:mhs'] || e.tags?.['ref:mérimée'] || '', kind: e.tags?.historic || e.tags?.building || '' })).filter((d) => Number.isFinite(d.lon) && Number.isFinite(d.lat));
}

// ---------- Géométries GeoJSON ----------
// Anneaux extérieurs d'une géométrie Polygon/MultiPolygon, [lon,lat].
export function outerRings(g) { return !g ? [] : g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : []; }
export function centroid(ring) { let x = 0, y = 0; for (const p of ring) { x += p[0]; y += p[1]; } return [x / ring.length, y / ring.length]; }
// Alleggit un anneau (au plus n sommets) en gardant un sommet sur k.
export function thin(ring, n = 400) { if (ring.length <= n) return ring; const k = Math.ceil(ring.length / n); return ring.filter((_, i) => i % k === 0 || i === ring.length - 1); }
// Polygone GeoJSON (WGS84) d'une emprise [w,s,e,n]
export const bboxPolygon = ([w, s, e, n]) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });

// ---------- Climat et air (Open-Meteo : réanalyse ERA5 et modèle CAMS, données ouvertes) ----------
export const AQI_BANDS = [[20, 'Bon'], [40, 'Correct'], [60, 'Moyen'], [80, 'Médiocre'], [100, 'Mauvais'], [Infinity, 'Très mauvais']];
export const aqiLabel = (v) => (Number.isFinite(v) ? AQI_BANDS.find(([max]) => v <= max)[1] : '?');
// daily : { time[], temperature_2m_mean[], temperature_2m_min[], precipitation_sum[], wind_speed_10m_max[], wind_direction_10m_dominant[] } sur plusieurs années pleines
export function climateStats(d) {
  const n = d.time.length, years = Math.max(1, n / 365.25), ok = (a) => a.filter(Number.isFinite);
  const mean = (a) => { const v = ok(a); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN; };
  const sum = (a) => ok(a).reduce((s, x) => s + x, 0);
  const sect = new Array(8).fill(0);
  d.wind_direction_10m_dominant.forEach((dir, i) => { const w = d.wind_speed_10m_max[i]; if (Number.isFinite(dir) && Number.isFinite(w)) sect[Math.round((((dir % 360) + 360) % 360) / 45) % 8] += w; });
  const names = ['du nord', 'du nord-est', 'de l\'est', 'du sud-est', 'du sud', 'du sud-ouest', 'de l\'ouest', 'du nord-ouest'];
  return { tMean: mean(d.temperature_2m_mean), rain: sum(d.precipitation_sum) / years, frost: ok(d.temperature_2m_min).filter((t) => t < 0).length / years, windy: ok(d.wind_speed_10m_max).filter((w) => w >= 50).length / years, windMean: mean(d.wind_speed_10m_max), dominant: sect.some((v) => v > 0) ? names[sect.indexOf(Math.max(...sect))] : '', years: Math.round(years) };
}

// ---------- OpenStreetMap (Overpass) : transports, équipements, énergie, archéologie ----------
export const centerOf = (e) => (e.type === 'node' ? [e.lon, e.lat] : e.center ? [e.center.lon, e.center.lat] : e.geometry?.length ? [e.geometry[0].lon, e.geometry[0].lat] : null);
export const distM = (lon1, lat1, lon2, lat2) => { const k = Math.PI / 180, dx = (lon2 - lon1) * k * Math.cos(((lat1 + lat2) / 2) * k), dy = (lat2 - lat1) * k; return 6371000 * Math.hypot(dx, dy); };
export const TRANSPORT = { bus: ['Arrêt de bus', [60, 140, 240]], rail: ['Gare, halte ou tramway', [220, 60, 60]], ev: ['Borne de recharge', [50, 190, 110]] };
export function classifyTransport(t) {
  if (t.highway === 'bus_stop' || t.public_transport === 'platform' && t.bus === 'yes') return 'bus';
  if (['station', 'halt', 'tram_stop'].includes(t.railway)) return 'rail';
  if (t.amenity === 'charging_station') return 'ev';
  return null;
}
export const EQUIP = {
  school: ['Éducation', [250, 190, 60]], health: ['Santé', [235, 80, 90]], shop: ['Commerces', [70, 190, 150]], service: ['Services publics', [90, 140, 240]], sport: ['Sport et loisirs', [170, 110, 230]],
};
export function classifyEquip(t) {
  if (['school', 'kindergarten', 'college', 'university', 'library'].includes(t.amenity)) return 'school';
  if (['hospital', 'clinic', 'doctors', 'pharmacy', 'dentist'].includes(t.amenity)) return 'health';
  if (['supermarket', 'bakery', 'convenience', 'butcher'].includes(t.shop) || t.amenity === 'marketplace') return 'shop';
  if (['townhall', 'post_office', 'police', 'fire_station'].includes(t.amenity)) return 'service';
  if (['sports_centre', 'swimming_pool', 'pitch', 'playground', 'stadium'].includes(t.leisure)) return 'sport';
  return null;
}
export const POWER = { line: ['Ligne électrique', [255, 220, 60]], sub: ['Poste électrique', [255, 140, 40]], gen: ['Installation de production', [80, 210, 120]], gas: ['Canalisation de gaz', [230, 90, 160]] };
export function classifyPower(t) {
  if (t.power === 'line' || t.power === 'minor_line') return 'line';
  if (t.power === 'substation') return 'sub';
  if (t.power === 'generator' || t.power === 'plant') return 'gen';
  if (t.man_made === 'pipeline' && /gas/.test(t.substance || '')) return 'gas';
  return null;
}
export const lineOf = (e) => (e.geometry || []).map((p) => [p.lon, p.lat]);

// ---------- Sols pollués et sites industriels (Géorisques : CASIAS et ICPE) ----------
export function parseCasias(json) {
  return (json?.casias?.data || []).filter((d) => d.geom?.coordinates).map((d) => ({ lon: d.geom.coordinates[0], lat: d.geom.coordinates[1], name: d.nom_etablissement || 'Site industriel', activity: d.activite_principale, status: d.statut, address: d.adresse || '' }));
}
export function parseIcpe(json) {
  return (json?.data || []).filter((d) => Number.isFinite(num(d.longitude)) && Number.isFinite(num(d.latitude))).map((d) => ({ lon: +d.longitude, lat: +d.latitude, name: d.raisonSociale || 'Installation classée', seveso: d.statutSeveso, status: d.etatActivite || '', address: [d.adresse1, d.commune].filter((x) => x && x.trim() !== '--').join(', ') }));
}

// ---------- Servitudes d'utilité publique (GPU, assiette-sup-s) ----------
export const SUP = { AC1: ['Abords de monument historique', [190, 120, 230]], AC2: ['Site inscrit ou classé', [60, 190, 160]], AC4: ['Site patrimonial remarquable', [220, 160, 80]], PM1: ['Plan de prévention des risques', [235, 80, 90]], I4: ['Ligne électrique', [250, 210, 60]] };
export const supColor = (t) => (SUP[t] ? SUP[t][1] : [150, 150, 170]);
export const supName = (t) => (SUP[t] ? SUP[t][0] : `Servitude ${t || ''}`.trim());

// ---------- Élections (Ministère de l'Intérieur, via data.gouv.fr) ----------
// Ligne CSV simple (guillemets doublés gérés)
export function parseCsvLine(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur); return out;
}
// Fichier présidentielle par commune, trié par (département, commune) : clé d'une ligne, comparaison, et extraction des lignes d'une commune
export const voteKey = (cols, h) => [cols[h.dep_code], cols[h.commune_code]];
export const cmpKey = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
export function parsePresCommune(lines, header, dep, com) {
  const h = Object.fromEntries(header.map((n, i) => [n, i])), rows = [];
  for (const l of lines) { if (!l) continue; const c = parseCsvLine(l); if (cmpKey(voteKey(c, h), [dep, com]) === 0) rows.push(c); }
  if (!rows.length) return null;
  const r0 = rows[0], n = (k) => +r0[h[k]];
  return { name: r0[h.commune_name], inscrits: n('inscrits_nb'), votants: n('votants_nb'), exprimes: n('exprimes_nb'), blancs: n('blancs_nb'), nuls: n('nuls_nb'), cands: rows.map((c) => ({ name: `${c[h.cand_prenom]} ${c[h.cand_nom]}`.trim(), nom: c[h.cand_nom], voix: +c[h.cand_nb_voix] })) };
}
// Présidentielle, second tour : lignes par bureau de vote et par candidat (API tabulaire)
export function aggregatePresBureaux(rows) {
  const bur = new Map(), cand = new Map();
  for (const r of rows) {
    const b = r['Code du b.vote'];
    if (!bur.has(b)) bur.set(b, { ins: +r.Inscrits || 0, vot: +r.Votants || 0, exp: +r['Exprimés'] || 0, bl: +r.Blancs || 0, nu: +r.Nuls || 0 });
    const k = r.Nom, c = cand.get(k) || { name: `${r['Prénom']} ${r.Nom}`.trim(), nom: r.Nom, voix: 0 };
    c.voix += +r.Voix || 0; cand.set(k, c);
  }
  const s = (f) => [...bur.values()].reduce((a, b) => a + b[f], 0);
  return { inscrits: s('ins'), votants: s('vot'), exprimes: s('exp'), blancs: s('bl'), nuls: s('nu'), cands: [...cand.values()] };
}
// Législatives 2024 : une ligne par bureau (ou commune), candidats en colonnes « … 1 » à « … N »
export function aggregateLegislatives(rows) {
  const cand = new Map(); let inscrits = 0, votants = 0, exprimes = 0, blancs = 0, nuls = 0;
  for (const r of rows) {
    inscrits += +r.Inscrits || 0; votants += +r.Votants || 0; exprimes += +r['Exprimés'] || 0; blancs += +r.Blancs || 0; nuls += +r.Nuls || 0;
    for (let k = 1; r[`Nom candidat ${k}`] !== undefined; k++) {
      const nom = r[`Nom candidat ${k}`]; if (!nom) continue;
      const key = `${nom}|${r[`Prénom candidat ${k}`]}`, c = cand.get(key) || { name: `${r[`Prénom candidat ${k}`]} ${nom}`.trim(), nom, nuance: r[`Nuance candidat ${k}`], voix: 0, elu: false };
      c.voix += +r[`Voix ${k}`] || 0; if (/[eé]lu/i.test(String(r[`Elu ${k}`] || ''))) c.elu = true; cand.set(key, c);
    }
  }
  return { inscrits, votants, exprimes, blancs, nuls, cands: [...cand.values()] };
}
// Classement : parts des exprimés, triées
export function shares(res) {
  const tot = res.exprimes || res.cands.reduce((a, c) => a + c.voix, 0) || 1;
  return res.cands.map((c) => ({ ...c, pct: (100 * c.voix) / tot })).sort((a, b) => b.voix - a.voix);
}
export const PRES_COLORS = { ARTHAUD: [170, 20, 40], ROUSSEL: [200, 30, 40], MACRON: [250, 200, 40], LASSALLE: [140, 150, 100], 'LE PEN': [20, 40, 110], ZEMMOUR: [90, 70, 50], 'MÉLENCHON': [230, 70, 60], HIDALGO: [240, 120, 160], JADOT: [60, 170, 80], 'PÉCRESSE': [60, 120, 220], POUTOU: [210, 50, 70], 'DUPONT-AIGNAN': [70, 90, 140] };
export const presColor = (nom) => PRES_COLORS[String(nom).toUpperCase()] || [150, 150, 170];
export const BLOCS = { RN: ['Extrême droite (RN et alliés)', [20, 40, 110]], ENS: ['Ensemble (centre et majorité)', [250, 200, 40]], DR: ['Droite (LR, UDI, divers droite)', [70, 130, 220]], NFP: ['Gauche (NFP et divers gauche)', [230, 70, 90]], EXG: ['Extrême gauche', [170, 20, 40]], DIV: ['Divers', [150, 150, 170]] };
const BLOC_OF = { RN: 'RN', UXD: 'RN', REC: 'RN', EXD: 'RN', ENS: 'ENS', DVC: 'ENS', HOR: 'ENS', MDM: 'ENS', LR: 'DR', DVD: 'DR', UDI: 'DR', DSV: 'DR', FI: 'NFP', SOC: 'NFP', ECO: 'NFP', COM: 'NFP', DVG: 'NFP', UG: 'NFP', VEC: 'NFP', RDG: 'NFP', EXG: 'EXG' };
export const blocOf = (nuance) => BLOC_OF[nuance] || 'DIV';
export const blocColor = (nuance) => BLOCS[blocOf(nuance)][1];

// ---------- Prix par année et temps à pied ----------
// Médiane du prix au m² par année de vente (années avec au moins `min` ventes), de la plus ancienne à la plus récente
export function dvfByYear(list, min = 3) {
  const by = new Map();
  for (const m of list) { if (!Number.isFinite(m.ppm2)) continue; const y = String(m.date || '').slice(0, 4); if (!/^\d{4}$/.test(y)) continue; (by.get(y) || by.set(y, []).get(y)).push(m.ppm2); }
  return [...by].filter(([, v]) => v.length >= min).map(([year, v]) => { v.sort((a, b) => a - b); return { year, n: v.length, median: v[Math.floor(v.length / 2)] }; }).sort((a, b) => (a.year < b.year ? -1 : 1));
}
export const walkMin = (m) => Math.max(1, Math.round(m / 80)); // 4,8 km/h

// Libellés français des valeurs OpenStreetMap, pour les éléments sans nom
export const OSM_LABEL = { school: 'École', kindergarten: 'Crèche', college: 'Collège', university: 'Université', library: 'Bibliothèque', hospital: 'Hôpital', clinic: 'Clinique', doctors: 'Cabinet médical', pharmacy: 'Pharmacie', dentist: 'Dentiste', marketplace: 'Marché', townhall: 'Mairie', post_office: 'Bureau de poste', police: 'Police', fire_station: 'Pompiers', supermarket: 'Supermarché', bakery: 'Boulangerie', convenience: 'Supérette', butcher: 'Boucherie', sports_centre: 'Centre sportif', swimming_pool: 'Piscine', stadium: 'Stade', playground: 'Aire de jeux', pitch: 'Terrain de sport', archaeological_site: 'Site archéologique', ruins: 'Ruines', megalith: 'Mégalithe', castle: 'Château', fort: 'Fort', tomb: 'Tombe', wayside_cross: 'Calvaire', monument: 'Monument' };
export const osmLabel = (v) => OSM_LABEL[v] || v || '';

// ---------- Fiches de détail (fenêtre) : lignes [libellé, valeur] et liens vers la source ----------
const SAFE = /^[\w.-]{2,30}$/;
export function dpeCard(d) {
  const rows = [['Étiquette énergie (DPE)', d.label]]; if (d.ges) rows.push(['Étiquette climat (GES)', d.ges]);
  if (d.address) rows.push(['Adresse', d.address]); if (d.kind) rows.push(['Type de bâtiment', d.kind]);
  if (d.year) rows.push(['Année de construction', String(d.year)]); if (d.surface) rows.push(['Surface habitable', `${Math.round(d.surface)} m²`]);
  if (d.conso) rows.push(['Consommation', `${Math.round(d.conso)} kWh/m²/an`]); if (d.date) rows.push(['Date du diagnostic', String(d.date).slice(0, 10)]);
  return { title: 'Détail du diagnostic', sub: 'Diagnostic de performance énergétique (ADEME)', rows, links: [['Jeu de données DPE (ADEME)', 'https://data.ademe.fr/datasets/dpe03existant'], ['Observatoire national des DPE (ADEME)', 'https://observatoire-dpe-audit.ademe.fr/']] };
}
export function riskCard(d) {
  const rows = [[d.kind === 'cavite' ? 'Cavité souterraine' : 'Mouvement de terrain', d.text]]; if (d.id) rows.push(['Identifiant', String(d.id)]);
  return { title: 'Détail du risque', sub: 'Géorisques (BRGM)', rows, links: [[d.kind === 'cavite' ? 'Cavités sur Géorisques' : 'Mouvements de terrain sur Géorisques', d.kind === 'cavite' ? 'https://www.georisques.gouv.fr/risques/cavites/donnees' : 'https://www.georisques.gouv.fr/risques/mouvements-de-terrain/donnees'], ['Géorisques', 'https://www.georisques.gouv.fr/']] };
}
export function heritageCard(d) {
  const lv = { 1: 'Internationale', 2: 'Nationale', 3: 'Régionale' }[d.level] || d.level; const rows = [['Nom', d.name]];
  if (lv) rows.push(['Niveau de protection', lv]); if (d.kind) rows.push(['Nature', d.kind]); if (d.ref) rows.push(['Référence', d.ref]);
  const links = []; if (SAFE.test(d.ref || '') && /^PA/i.test(d.ref)) links.push(['Notice Mérimée (POP, ministère de la Culture)', `https://www.pop.culture.gouv.fr/notice/merimee/${d.ref}`]);
  links.push(['Monuments historiques (data.gouv.fr)', 'https://www.data.gouv.fr/datasets/liste-des-immeubles-proteges-au-titre-des-monuments-historiques/'], ['Données OpenStreetMap (patrimoine)', 'https://wiki.openstreetmap.org/wiki/Key:heritage']);
  return { title: 'Détail du monument', sub: 'Patrimoine protégé', rows, links };
}
