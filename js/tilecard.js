// Fiche de la dalle : chiffres clés de ce qui est ouvert en 3D (points, densité, altitudes, date du relevé, source IGN).
import { $, fmtLL } from './util.js';
import { state } from './state.js';
import { toWgs } from './geo.js';
import { fmtM, fmtArea } from './units.js';

// Date de création du fichier LAS (année + jour de l'année) en « jj/mm/aaaa », ou null
export function lasDate(year, dayOfYear) {
  if (!year || !dayOfYear || year < 1990 || year > 2100 || dayOfYear < 1 || dayOfYear > 366) return null;
  const d = new Date(Date.UTC(year, 0, dayOfYear));
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}
const fmtInt = (n) => Math.round(n).toLocaleString('fr-FR');

// Lignes [libellé, valeur] de la fiche à partir de chiffres bruts
export function tileFacts({ names, total, loaded, areaM2, zMin, zMax, center, dates }) {
  const rows = [[names.length > 1 ? `Dalles (${names.length})` : 'Dalle', names.join(', ')]];
  rows.push(['Points au total', fmtInt(total)]);
  rows.push(['Points affichés', `${fmtInt(loaded)} (${total ? ((100 * loaded) / total).toFixed(1).replace('.', ',') : '0'} %)`]);
  if (areaM2 > 0) rows.push(['Emprise', fmtArea(areaM2)], ['Densité moyenne', `${(total / areaM2).toFixed(1).replace('.', ',')} pts/m²`]);
  if (Number.isFinite(zMin) && Number.isFinite(zMax)) rows.push(['Altitudes', `${fmtM(zMin, 0)} à ${fmtM(zMax, 0)}`]);
  if (center) rows.push(['Centre', fmtLL(center.lat, center.lon)]);
  if (dates && dates.length) rows.push(['Date du fichier', [...new Set(dates)].join(', ')]);
  rows.push(['Système', 'Lambert-93, altitudes IGN69']);
  return rows;
}

export function currentFacts() {
  const S = state.session, s = state.store;
  if (!S || !s) return null;
  const boxes = state.tileBoxes || [], area = boxes.reduce((t, b) => t + (b[2] - b[0]) * (b[3] - b[1]), 0), oz = S.origin?.[2] ?? 0;
  const tb = state.tileBox, [lon, lat] = tb ? toWgs.forward([(tb[0] + tb[2]) / 2, (tb[1] + tb[3]) / 2]) : [null, null];
  const tiles = [...S.tiles.values()];
  return tileFacts({
    names: tiles.map((t) => t.id), total: S.total, loaded: S.loadedPts, areaM2: area,
    zMin: S.zMin + oz, zMax: S.zMax + oz, center: tb ? { lat, lon } : null,
    dates: tiles.map((t) => lasDate(t.extra?.fileCreationYear, t.extra?.fileCreationDayOfYear)).filter(Boolean),
  });
}

export function openTileCard() {
  const rows = currentFacts(), tb = $('tilecard-table'), src = $('tilecard-sources');
  if (!rows) return;
  tb.replaceChildren(...rows.map(([k, v]) => { const tr = document.createElement('tr'), a = document.createElement('td'), b = document.createElement('td'); a.textContent = k; b.textContent = v; tr.append(a, b); return tr; }));
  src.replaceChildren(...[...state.session.tiles.values()].filter((t) => /^https:/.test(t.source)).slice(0, 6).map((t) => { const a = document.createElement('a'); a.href = t.source; a.target = '_blank'; a.rel = 'noopener'; a.textContent = `Fichier IGN ${t.id}`; return a; }));
  $('tilecard').showModal();
}

export function initTileCard() {
  $('btn-tilecard').onclick = openTileCard;
  $('tilecard-close').onclick = () => $('tilecard').close();
  $('tilecard').addEventListener('click', (e) => { if (e.target === $('tilecard')) $('tilecard').close(); });
}
