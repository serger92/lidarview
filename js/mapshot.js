// Export de la carte 2D en image PNG (ce que l'on voit : fond, couches, grille des dalles, sélection).
import { $, status, fmtLL, download, stamp } from './util.js';
import { map } from './map.js';
import { makePdf } from './pdfcore.js';
import { tr } from './i18n.js';

function credit() {
  const v = $('base').value, base = v === 'osm' ? '© OpenStreetMap contributors' : { esri: '© Esri, Maxar', esristreet: '© Esri, HERE, Garmin, OSM', esritopo: '© Esri, HERE, Garmin, USGS, OSM', voyager: '© CARTO, OSM', cartolight: '© CARTO, OSM', cartodark: '© CARTO, OSM', cyclosm: '© CyclOSM, OSM', osmfr: '© OpenStreetMap France' }[v] || '© IGN';
  const c = map.getCenter();
  return `${base} — ${fmtLL(c.lat, c.lng)} · zoom ${map.getZoom().toFixed(1)}`;
}

// Image de la carte telle qu'affichée, avec son crédit ; rappelle done(canvas, texte du crédit)
function render(done) {
  const src = map.getCanvas();
  const out = document.createElement('canvas');
  out.width = src.width; out.height = src.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(src, 0, 0);
  const fs = Math.max(12, Math.round(out.height / 55)), text = credit();
  ctx.font = `${fs}px system-ui, sans-serif`;
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(fs / 2, out.height - fs * 2.3, tw + fs, fs * 1.9); // pastille sombre : lisible sur tous les fonds
  ctx.fillStyle = '#fff'; ctx.fillText(text, fs, out.height - fs * 1.15);
  done(out, text);
}
function capture() {
  render((out) => out.toBlob((b) => {
    if (!b) { status('Export impossible : le navigateur a refusé de produire l\'image.'); return; }
    download(`lidarhd_carte_${stamp()}.png`, [b], 'image/png');
    status('Carte exportée en PNG.');
  }, 'image/png'));
}
// attend un rendu complet : le tampon de MapLibre n'est valide qu'à ce moment-là
const afterRender = (fn) => { map.once('render', fn); map.triggerRepaint(); };

function pdf() {
  render((out, text) => out.toBlob(async (b) => {
    if (!b) { status('Export impossible : le navigateur a refusé de produire l\'image.'); return; }
    const bytes = makePdf(new Uint8Array(await b.arrayBuffer()), out.width, out.height, 'LidarView — ' + tr('Carte'), text);
    download(`lidarhd_carte_${stamp()}.pdf`, [bytes], 'application/pdf');
    status('Carte exportée en PDF.');
  }, 'image/jpeg', 0.92));
}

function print() {
  render((out, text) => {
    const box = $('report');
    box.innerHTML = '';
    const h = document.createElement('h1'); h.textContent = 'LidarView — ' + tr('Carte');
    const img = document.createElement('img'); img.alt = ''; img.src = out.toDataURL('image/jpeg', 0.92);
    const p = document.createElement('p'); p.className = 'rp-foot'; p.textContent = text;
    box.append(h, img, p); box.hidden = false;
    setTimeout(() => window.print(), 150); // le report se referme tout seul à la fin de l'impression
  });
}

export function initMapShot() {
  $('btn-png').onclick = () => afterRender(capture);
  $('btn-pdf').onclick = () => afterRender(pdf);
  $('btn-print').onclick = () => afterRender(print);
}
