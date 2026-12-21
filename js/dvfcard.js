// Fiche d'une vente DVF (demande de valeurs foncières) : surfaces, pièces, parcelles, prix au m² et liens vers la source
import { $ } from './util.js';
import { tr } from './i18n.js';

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
  for (const t of d.lands) rows.push([`Terrain : ${t.nature}`, `${fr(t.surface)} m²`]);
  if (d.lots > 0) rows.push(['Nombre de lots', String(d.lots)]);
  if (d.parcels.length) rows.push([d.parcels.length > 1 ? 'Parcelles cadastrales' : 'Parcelle cadastrale', d.parcels.slice(0, 6).join(', ') + (d.parcels.length > 6 ? '…' : '')]);
  return rows;
}

// Liens vers la source : la ligne exacte dans l'API des données, le jeu de données et le visualiseur officiel
export function dvfLinks(d) {
  const links = [];
  if (RES_OK.test(d.res || '') && ID_OK.test(d.id || '')) links.push(['Cette vente dans les données source (JSON)', `https://tabular-api.data.gouv.fr/api/resources/${d.res}/data/?id_mutation__exact=${encodeURIComponent(d.id)}`]);
  links.push(['Jeu de données DVF géolocalisé (data.gouv.fr)', 'https://www.data.gouv.fr/datasets/demandes-de-valeurs-foncieres-geolocalisees/']);
  links.push(['Visualiseur officiel DVF (DGFiP / Etalab)', 'https://app.dvf.etalab.gouv.fr/']);
  return links;
}

export function openDvf(d) {
  const tb = $('dvfcard-table'), src = $('dvfcard-sources'); tb.replaceChildren(); src.replaceChildren();
  for (const [k, v] of dvfFacts(d)) {
    const tr_ = tb.insertRow(), a = tr_.insertCell(), b = tr_.insertCell();
    a.textContent = k.includes(' : ') ? tr(k.split(' : ')[0]) + ' : ' + tr(k.split(' : ').slice(1).join(' : ')) : tr(k);
    b.textContent = v.replace(/ pièces?/, (m) => ' ' + tr(m.trim()));
  }
  const note = document.createElement('small'); note.textContent = `${tr('Source')} : ${d.resTitle || 'DVF'} · ${tr('Vente')} ${d.id}`; src.append(note);
  for (const [label, url] of dvfLinks(d)) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = tr(label) + ' ↗'; src.append(a); }
  $('dvfcard-close').onclick = () => $('dvfcard').close();
  $('dvfcard').showModal();
}
