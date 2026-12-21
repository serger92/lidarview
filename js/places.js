// Lieux enregistrés : mémorisés dans le navigateur (localStorage), pour retrouver facilement les endroits visités.
import { $, status, fmtLL, motionMs } from './util.js';
import { map } from './map.js';
import { loadPlaces, savePlaces, addPlace, removePlace, renamePlace } from './placesData.js';

let places = loadPlaces(localStorage);
const persist = () => { if (!savePlaces(localStorage, places)) status('Impossible de sauvegarder (stockage du navigateur plein ou désactivé).'); };

const fmtDate = (t) => new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });

// Nom proposé : l'adresse la plus proche d'après le géocodeur inverse (repli : les coordonnées)
async function suggestName(lng, lat) {
  try {
    const r = await fetch(`https://data.geopf.fr/geocodage/reverse?lon=${lng}&lat=${lat}&limit=1`);
    const f = (await r.json()).features?.[0];
    return f?.properties?.label || null;
  } catch { return null; }
}

function openForm() {
  $('places').open = true;
  const c = map.getCenter();
  const form = $('place-form'), input = $('place-name');
  form.hidden = false; $('place-add').hidden = true;
  input.value = fmtLL(c.lat, c.lng);
  input.focus(); input.select();
  let typed = false;
  input.oninput = () => { typed = true; };
  suggestName(c.lng, c.lat).then((label) => { if (label && !typed && !form.hidden) { input.value = label; input.select(); } });
}
function closeForm() { $('place-form').hidden = true; $('place-add').hidden = false; }

function save(name) {
  const c = map.getCenter();
  places = addPlace(places, { id: Date.now(), name: name.trim() || fmtLL(c.lat, c.lng), center: [c.lng, c.lat], zoom: +map.getZoom().toFixed(2), base: $('base').value, date: Date.now() });
  persist(); render();
  status(`Emplacement enregistré : ${places[0].name}`);
}

function go(p) {
  if ($('base').value !== p.base) { $('base').value = p.base; $('base').dispatchEvent(new Event('change')); }
  map.flyTo({ center: p.center, zoom: p.zoom, duration: motionMs(1200) });
}

function render() {
  $('places-count').textContent = places.length ? `(${places.length})` : '';
  const list = $('place-list');
  if (!places.length) { list.innerHTML = '<div class="empty-note">Aucun lieu pour l\'instant. Place la carte sur un endroit puis clique sur l\'étoile.</div>'; return; }
  list.replaceChildren(...places.map((p) => {
    const row = document.createElement('div');
    row.className = 'place';
    const main = document.createElement('button');
    main.type = 'button'; main.className = 'place-main'; main.title = 'Aller à ce lieu';
    const name = document.createElement('span'); name.className = 'place-name'; name.textContent = p.name;
    const meta = document.createElement('small'); meta.textContent = `${fmtDate(p.date)} · zoom ${p.zoom.toFixed(1)}`;
    main.append(name, meta);
    main.onclick = () => go(p);
    const edit = document.createElement('button');
    edit.type = 'button'; edit.className = 'place-act'; edit.title = 'Renommer'; edit.textContent = '✎';
    edit.onclick = () => rename(p, row, main);
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'place-act'; del.title = 'Supprimer'; del.textContent = '✕';
    del.onclick = () => { places = removePlace(places, p.id); persist(); render(); };
    row.append(main, edit, del);
    return row;
  }));
}

function rename(p, row, main) {
  const input = document.createElement('input');
  input.type = 'text'; input.value = p.name; input.maxLength = 80; input.className = 'place-edit';
  main.replaceWith(input);
  input.focus(); input.select();
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    if (ok && input.value.trim()) { places = renamePlace(places, p.id, input.value); persist(); }
    render();
  };
  input.onkeydown = (e) => { if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); };
  input.onblur = () => finish(true);
}

export function initPlaces() {
  $('btn-save').onclick = openForm;
  $('place-add').onclick = openForm;
  $('place-cancel').onclick = closeForm;
  $('place-form').onsubmit = (e) => { e.preventDefault(); save($('place-name').value); closeForm(); };
  $('place-name').onkeydown = (e) => { if (e.key === 'Escape') closeForm(); };
  render();
}
