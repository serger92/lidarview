// Fiche d'une vente DVF (demande de valeurs foncières) : surfaces, pièces, parcelles, prix au m² et liens vers la source
import { $ } from './util.js';
import { tr } from './i18n.js';
import { state } from './state.js';
import { toL93 } from './geo.js';
import { groundZ } from './ground.js';
import { focusView } from './render.js';
import { listBuildings } from './building.js';

const fr = (v, d = 0) => v.toLocaleString('fr-FR', { maximumFractionDigits: d });
const ID_OK = /^[\w-]{3,40}$/, RES_OK = /^[0-9a-f-]{36}$/;

// Lignes [libellé, valeur] de la fiche, à partir du détail d'une mutation (pur : testable sans DOM)
export function dvfFacts(d) {
  const rows = [['Date de la vente', d.date], ['Prix', `${fr(d.value)} €`]];
  const place = [d.address, [d.cp, d.commune].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  if (place) rows.push(['Adresse', place]);
  if (Number.isFinite(d.ppm2)) rows.push(['Prix au m² habitable', `${fr(Math.round(d.ppm2))} €/m²`]);
  d.locals.forEach((l, i) => {
    const bits = [];
    if (l.surface > 0) bits.push(`${fr(l.surface)} m²`);
    if (l.rooms > 0) bits.push(`${l.rooms} ${l.rooms > 1 ? 'pièces' : 'pièce'}`);
    rows.push([d.locals.length > 1 ? `Local ${i + 1} : ${l.type}` : l.type, bits.join(' · ') || '—']);
  });
  // La surface Carrez est portée par le lot : on la répète sur chaque ligne du DVF, on ne l'affiche qu'une fois
  const carrez = [...new Set(d.locals.flatMap((l) => l.carrez))];
  if (carrez.length) rows.push(['Surface Carrez', carrez.map((c) => `${fr(c, 2)} m²`).join(' + ')]);
  if (d.locals.length > 1 && d.built > 0) rows.push(['Surface bâtie totale', `${fr(d.built)} m²`]);
  if (d.land > 0) rows.push(['Surface du terrain', `${fr(d.land)} m²`]);
  for (const t of d.lands) rows.push([`Parcelle de terrain : ${t.nature}`, `${fr(t.surface)} m²`]);
  if (d.lots > 0) rows.push(['Nombre de lots', String(d.lots)]);
  if (d.parcels.length) rows.push([d.parcels.length > 1 ? 'Parcelles cadastrales' : 'Parcelle cadastrale', d.parcels.slice(0, 6).join(', ') + (d.parcels.length > 6 ? '…' : '')]);
  return rows;
}

// Liens vers la source : la ligne exacte dans l'API des données, le jeu de données et le visualiseur officiel
// Écart (en %) du prix au m² d'une vente avec la médiane de la zone, ou NaN
export const dvfVsMedian = (ppm2, median) => (Number.isFinite(ppm2) && Number.isFinite(median) && median > 0 ? Math.round((100 * (ppm2 - median)) / median) : NaN);
// Bâtiment le plus proche d'un point (x, y relatifs à l'origine de la scène) parmi ceux détectés dans le nuage, à moins de maxD mètres
export function nearestBuilding(list, x, y, maxD = 25) {
  let best = null, bd = maxD;
  for (const b of list) { const d = Math.hypot(b.cx - x, b.cy - y); if (d < bd) { bd = d; best = b; } }
  return best && { ...best, dist: bd };
}
// Code d'une parcelle cadastrale « 74010000CD0097 » → paramètres de l'API Carto
export function parcelParts(id) { const m = /^(\d{5})(\d{3})([A-Z0-9]{2})(\d{4})$/.exec(id || ''); return m && { code_insee: m[1], section: m[3], numero: m[4] }; }

export function dvfLinks(d) {
  const links = [];
  if (RES_OK.test(d.res || '') && ID_OK.test(d.id || '')) links.push(['Cette vente dans les données source (JSON)', `https://tabular-api.data.gouv.fr/api/resources/${d.res}/data/?id_mutation__exact=${encodeURIComponent(d.id)}`]);
  if (Number.isFinite(d.lon) && Number.isFinite(d.lat)) links.push(['Cette parcelle sur le cadastre (Géoportail)', `https://www.geoportail.gouv.fr/carte?c=${d.lon.toFixed(6)},${d.lat.toFixed(6)}&z=19&l0=ORTHOIMAGERY.ORTHOPHOTOS::GEOPORTAIL:OGC:WMTS(1)&l1=CADASTRALPARCELS.PARCELLAIRE_EXPRESS::GEOPORTAIL:OGC:WMTS(1)&permalink=yes`]);
  links.push(['Jeu de données DVF géolocalisé (data.gouv.fr)', 'https://www.data.gouv.fr/datasets/demandes-de-valeurs-foncieres-geolocalisees/']);
  links.push(['Visualiseur officiel DVF (DGFiP / Etalab)', 'https://app.dvf.etalab.gouv.fr/']);
  return links;
}

// Fiche générique { title, sub, rows, links } (DPE, risques, patrimoine)
export function openCard(c) {
  const tb = $('dvfcard-table'), src = $('dvfcard-sources'); tb.replaceChildren(); src.replaceChildren(); openDvf.token = (openDvf.token || 0) + 1;
  $('dvfcard-title').textContent = tr(c.title); $('dvfcard-sub').textContent = tr(c.sub);
  for (const [k, v] of c.rows) { const r = tb.insertRow(); r.insertCell().textContent = tr(k); r.insertCell().textContent = tr(String(v)); }
  for (const [label, url] of c.links) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = tr(label) + ' ↗'; src.append(a); }
  $('dvfcard-close').onclick = () => $('dvfcard').close(); $('dvfcard').showModal();
}
const bCache = new WeakMap();
const sceneXY = (d) => { const s = state.store; if (!s) return null; const [X, Y] = toL93.forward([d.lon, d.lat]); return [X - s.origin[0], Y - s.origin[1]]; };
function buildingOf(d) {
  const s = state.store, xy = s && sceneXY(d); if (!xy) return null;
  let list = bCache.get(s); if (!list) { const g = state.ground; list = listBuildings(s, (x, y) => (g ? groundZ(g, x, y) : 0)); bCache.set(s, list); }
  const b = nearestBuilding(list, xy[0], xy[1]); return b && { ...b, x: xy[0], y: xy[1], z: state.ground ? groundZ(state.ground, xy[0], xy[1]) : 0 };
}
function addRow(tb, k, v) { const r = tb.insertRow(), a = r.insertCell(), b = r.insertCell(); a.textContent = tr(k); b.textContent = v; return r; }

export function openDvf(d, ctx = {}) {
  const tb = $('dvfcard-table'), src = $('dvfcard-sources'), token = (openDvf.token = (openDvf.token || 0) + 1); tb.replaceChildren(); src.replaceChildren();
  for (const [k, v] of dvfFacts(d)) {
    const tr_ = tb.insertRow(), a = tr_.insertCell(), b = tr_.insertCell();
    a.textContent = k.includes(' : ') ? tr(k.split(' : ')[0]) + ' : ' + tr(k.split(' : ').slice(1).join(' : ')) : tr(k);
    b.textContent = v.replace(/ pièces?/, (m) => ' ' + tr(m.trim()));
  }
  $('dvfcard-title').textContent = tr('Détail de la vente'); $('dvfcard-sub').textContent = tr('Demande de valeurs foncières (DVF)');
  const gap = dvfVsMedian(d.ppm2, ctx.median);
  if (Number.isFinite(gap)) addRow(tb, 'Écart avec la médiane de la zone', `${gap > 0 ? '+' : ''}${gap} % (${tr('médiane')} ${fr(Math.round(ctx.median))} €/m²)`);
  const note = document.createElement('small'); note.textContent = `${tr('Source')} : ${d.resTitle || 'DVF'} · ${tr('Vente')} ${d.id}`; src.append(note);
  for (const [label, url] of dvfLinks(d)) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = tr(label) + ' ↗'; src.append(a); }
  // Bâtiment repéré dans le nuage LiDAR ouvert (si la vente est dans la scène)
  let b = null; try { b = buildingOf(d); } catch { b = null; }
  if (b) {
    addRow(tb, 'Bâtiment LiDAR : hauteur', `${fr(b.height, 1)} m (≈ ${Math.max(1, Math.round(b.height / 2.8))} ${tr('niveaux')})`);
    addRow(tb, 'Bâtiment LiDAR : emprise au sol', `${fr(Math.round(b.area))} m²`);
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn'; btn.textContent = tr('Voir le bâtiment en 3D');
    btn.onclick = () => { $('dvfcard').close(); focusView({ x: b.x, y: b.y, z: b.z }); };
    src.after(btn); btn.dataset.tmp = '1';
  } else if (state.store && sceneXY(d)) addRow(tb, 'Bâtiment LiDAR', tr('non repéré près de ce point'));
  // Surface cadastrale des parcelles (API Carto IGN)
  const parts = d.parcels.slice(0, 3).map(parcelParts).filter(Boolean);
  if (parts.length) {
    const r = addRow(tb, 'Surface cadastrale', '…');
    Promise.all(parts.map((p) => fetch('https://apicarto.ign.fr/api/cadastre/parcelle?' + new URLSearchParams(p), { signal: AbortSignal.timeout(15000) }).then((x) => x.json()).then((j) => j.features?.[0]?.properties?.contenance).catch(() => null)))
      .then((v) => { if (token !== openDvf.token) return; const ok_ = v.filter(Number.isFinite); r.cells[1].textContent = ok_.length ? ok_.map((m) => `${fr(m)} m²`).join(' + ') : '—'; });
  }
  $('dvfcard-close').onclick = () => $('dvfcard').close();
  $('dvfcard').addEventListener('close', () => document.querySelectorAll('#dvfcard [data-tmp]').forEach((e) => e.remove()), { once: true });
  $('dvfcard').showModal();
}
