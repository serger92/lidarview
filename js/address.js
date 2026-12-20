// Fiche « adresse » : un clic sur la scène 3D réunit en une carte le bâtiment, le relief et les données ouvertes autour du point.
import { $, status } from './util.js';
import { state } from './state.js';
import { toWgs } from './geo.js';
import { groundZ, slopeAt } from './ground.js';
import { buildingAt, ensureBuildings } from './vectors.js';
import { ensureData, sourceLabel } from './opendata.js';
import { around } from './addresscore.js';
import { walkMin } from './opendatacore.js';
import { fmtM, fmtSlope } from './units.js';
import { tr } from './i18n.js';
import { openNeighbourhood } from './map.js';

let on = false;
export const cardOn = () => on;
const ORDER = ['plu', 'sup', 'risk', 'nature', 'heritage', 'dvf', 'dpe', 'sites', 'transport', 'equip'];
const WALK = new Set(['transport', 'equip']); // lieux de vie : on ajoute le temps à pied

export function setCard(want) {
  on = want;
  $('btn-card').classList.toggle('active', on); $('btn-card').setAttribute('aria-pressed', on);
  document.body.classList.toggle('gmaps-mode', on);
  if (on) status('Clique un point de la scène : sa fiche (bâtiment, relief, urbanisme, risques, ventes) s\'affiche (Échap pour annuler).');
}

const row = (k, v) => { const li = document.createElement('li'), b = document.createElement('b'); b.textContent = tr(k) + ' '; li.append(b, document.createTextNode(v)); return li; };

let seq = 0;
export async function showCard(x, y) {
  const my = ++seq; // x, y : mètres relatifs à l'origine du nuage
  const s = state.store, g = state.ground; if (!s) return;
  const [lon, lat] = toWgs.forward([x + s.origin[0], y + s.origin[1]]), card = $('addr-card'), ul = $('addr-rows');
  card.hidden = false; ul.replaceChildren();
  const z = g ? groundZ(g, x, y) + s.origin[2] : NaN;
  $('addr-title').textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  ul.append(row('Altitude du sol', Number.isFinite(z) ? fmtM(z) : '—'), row('Pente', g ? fmtSlope(Math.tan((slopeAt(g, x, y) * Math.PI) / 180) * 100) : '—'));
  const rest = document.createElement('li'); rest.textContent = tr('Chargement des données ouvertes…'); ul.append(rest);
  const token = state.loadToken;
  await ensureBuildings().catch(() => {});
  if (my !== seq || token !== state.loadToken) return;
  const b = buildingAt(x + s.origin[0], y + s.origin[1]);
  if (b) ul.insertBefore(row('Bâtiment', `${b.h ? fmtM(b.h) : '—'}${b.usage ? ' · ' + tr(b.usage) : ''}${b.etages ? ` · ${b.etages} ${tr('étages')}` : ''}`), rest);
  const res = await Promise.all(ORDER.map((id) => ensureData(id)));
  if (my !== seq || token !== state.loadToken) return;
  rest.remove();
  let found = 0;
  ORDER.forEach((id, i) => {
    const d = res[i]; if (!d?.items) return;
    const { inside, near } = around(d.items, lon, lat, WALK.has(id) ? 500 : id === 'dvf' || id === 'dpe' ? 120 : 250, WALK.has(id) || id === 'dvf' || id === 'dpe' ? 3 : 2);
    const parts = [...inside.slice(0, 3).map((it) => tr(it.text)), ...near.map(({ it, d: m }) => `${tr(it.text)} (${Math.round(m)} m${WALK.has(id) ? ` · ${walkMin(m)} min ${tr('à pied')}` : ''})`)];
    if (parts.length) { found++; ul.append(row(sourceLabel(id), parts.join(' · '))); }
  });
  if (!found) ul.append(row('Données ouvertes', tr('rien de recensé autour de ce point')));
}

export function initAddress() {
  $('btn-card').onclick = () => setCard(!on);
  $('btn-quarter').onclick = () => {
    const ids = [...(state.session?.tiles.keys() || [])];
    if (ids.length !== 1) { status('Le mode quartier part d\'une seule dalle ouverte.'); return; }
    openNeighbourhood(ids[0]);
  };
  $('addr-close').onclick = () => { $('addr-card').hidden = true; };
  addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (on) setCard(false); else $('addr-card').hidden = true; } });
}
