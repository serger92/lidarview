// Recherche de lieu (géocodeur de la Géoplateforme IGN) et « Ma position ».
import maplibregl from 'maplibre-gl';
import { $, status, motionMs } from './util.js';
import { map } from './map.js';
import { mergeResults } from './searchData.js';

const API = 'https://data.geopf.fr/geocodage/search';

let marker = null;
let items = [], active = -1, timer = 0, seq = 0;

function placeMarker(lngLat, color = '#ffb02e') {
  marker?.remove();
  marker = new maplibregl.Marker({ color }).setLngLat(lngLat).addTo(map);
}

async function fetchResults(q) {
  const get = (extra) => fetch(`${API}?q=${encodeURIComponent(q)}&limit=5${extra}`).then((r) => r.json()).then((d) => d.features || []).catch(() => []);
  // les communes d'abord (« annecy » doit proposer la ville avant ses rues), puis tout le reste
  const [towns, all] = await Promise.all([get('&type=municipality'), get('')]);
  return mergeResults(towns, all);
}

function render() {
  const box = $('results');
  box.hidden = !items.length;
  box.replaceChildren(...items.map((it, i) => {
    const row = document.createElement('div');
    row.className = 'result' + (i === active ? ' active' : '');
    const name = document.createElement('span'); name.textContent = it.label;
    const kind = document.createElement('small'); kind.textContent = it.kind;
    row.append(name, kind);
    row.onmousedown = (e) => { e.preventDefault(); choose(i); }; // mousedown : avant que le champ ne perde le focus
    return row;
  }));
}

function choose(i) {
  const it = items[i];
  if (!it) return;
  $('q').value = it.label;
  items = []; active = -1; render();
  placeMarker(it.center);
  map.flyTo({ center: it.center, zoom: it.zoom, duration: motionMs(1200) });
  status(`${it.label} — zoome à 13 ou plus pour voir les dalles LiDAR HD.`);
}

async function search() {
  const q = $('q').value.trim();
  if (q.length < 2) { items = []; render(); return; }
  const mine = ++seq;
  const res = await fetchResults(q);
  if (mine !== seq) return; // une recherche plus récente a été lancée
  items = res; active = res.length ? 0 : -1;
  render();
  if (!res.length) { $('results').hidden = false; $('results').innerHTML = '<div class="result empty">Aucun résultat</div>'; }
}

function locate() {
  if (!navigator.geolocation) { status('Géolocalisation indisponible sur ce navigateur.'); return; }
  status('Recherche de votre position…');
  navigator.geolocation.getCurrentPosition(
    (p) => {
      const c = [p.coords.longitude, p.coords.latitude];
      placeMarker(c, '#2f81f7');
      map.flyTo({ center: c, zoom: 15, duration: motionMs(1200) });
      status(`Position trouvée (± ${Math.round(p.coords.accuracy)} m).`);
    },
    (e) => status(e.code === 1 ? 'Position refusée : autorise la géolocalisation pour ce site.' : 'Position introuvable.'),
    { enableHighAccuracy: true, timeout: 10000 },
  );
}

export function initSearch() {
  const q = $('q');
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 250); });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      render(); e.preventDefault();
    } else if (e.key === 'Enter') {
      if (items.length) choose(Math.max(active, 0));
      else search();
    } else if (e.key === 'Escape') { items = []; active = -1; render(); q.blur(); }
  });
  q.addEventListener('blur', () => setTimeout(() => { items = []; render(); }, 120));
  q.addEventListener('focus', () => { if (q.value.trim().length >= 2) search(); });
  $('btn-locate').onclick = locate;
}
