// Photos aériennes IGN (actuelle ou historiques) utilisées comme couleur des points : image WMS en Lambert-93 sur l'emprise des dalles, échantillonnée pixel par pixel.
import { $, status } from './util.js';
import { state, hooks } from './state.js';

const WMS = 'https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&STYLES=&CRS=EPSG:2154';
// Périodes proposées : l'orthophoto actuelle (JPEG) et les campagnes anciennes (PNG : elles ont une couche de transparence là où il n'y a pas de photo)
export const PHOTO_PERIODS = [
  { id: 'now', label: 'Actuelle', layer: 'ORTHOIMAGERY.ORTHOPHOTOS', fmt: 'jpeg' },
  { id: '2016', label: '2016-2020', layer: 'ORTHOIMAGERY.ORTHOPHOTOS2016-2020', fmt: 'png' },
  { id: '2011', label: '2011-2015', layer: 'ORTHOIMAGERY.ORTHOPHOTOS2011-2015', fmt: 'png' },
  { id: '2006', label: '2006-2010', layer: 'ORTHOIMAGERY.ORTHOPHOTOS2006-2010', fmt: 'png' },
  { id: '2000', label: '2000-2005', layer: 'ORTHOIMAGERY.ORTHOPHOTOS2000-2005', fmt: 'png' },
  { id: '1980', label: '1980-1995', layer: 'ORTHOIMAGERY.ORTHOPHOTOS.1980-1995', fmt: 'png' },
  { id: '1965', label: '1965-1980', layer: 'ORTHOIMAGERY.ORTHOPHOTOS.1965-1980', fmt: 'png' },
  { id: '1950', label: '1950-1965', layer: 'ORTHOIMAGERY.ORTHOPHOTOS.1950-1965', fmt: 'png' },
];
export const photoPeriod = (id) => PHOTO_PERIODS.find((p) => p.id === id) || PHOTO_PERIODS[0];
export function photoUrl(id, box, w, h) {
  const p = photoPeriod(id);
  return `${WMS}&LAYERS=${p.layer}&FORMAT=image/${p.fmt}&BBOX=${box.join(',')}&WIDTH=${w}&HEIGHT=${h}`;
}
// Luminosité perçue d'une couleur RVB 0-255, entre 0 et 1
export const luminance = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
let lumCur = [0, 1]; // lu à chaque point : mis en cache, pas relu dans le DOM
export const lumRange = () => lumCur;
// Applique le filtre de luminosité à la couleur déjà écrite dans out[j..j+2] : les points hors plage sont assombris et grisés
export function applyLumFilter(out, j, lo, hi) {
  if (lo <= 0 && hi >= 1) return false;
  const l = luminance(out[j], out[j + 1], out[j + 2]);
  if (l >= lo && l <= hi) return false;
  out[j] = out[j] * 0.12 + 34; out[j + 1] = out[j + 1] * 0.12 + 36; out[j + 2] = out[j + 2] * 0.12 + 42;
  return true;
}

// Part des pixels réellement couverts par une photo (alpha non nul)
export function coverage(data) {
  let n = 0; const px = data.length / 4;
  for (let k = 3; k < data.length; k += 4) if (data[k] > 8) n++;
  return px ? n / px : 0;
}
const MAX_PX = 4096, MIN_RES = 0.5; // pas plus de 4096 px de côté, jamais mieux que 0,5 m/px (résolution de l'image source)

// Taille de l'image pour une emprise (Lambert-93) : { w, h, res } en pixels et mètres par pixel
export function imageSize(bbox) {
  const [x0, y0, x1, y1] = bbox, ext = Math.max(x1 - x0, y1 - y0), res = Math.max(MIN_RES, ext / MAX_PX);
  return { w: Math.max(1, Math.round((x1 - x0) / res)), h: Math.max(1, Math.round((y1 - y0) / res)), res };
}

// Écrit la couleur du pixel sous (x, y) (Lambert-93) dans out[j..j+2] ; renvoie false si le point est hors de l'image ou sur un pixel sans photo (transparent)
export function sampleImage(img, x, y, out, j) {
  const [x0, y0, x1, y1] = img.bbox, u = ((x - x0) / (x1 - x0)) * img.w, v = ((y1 - y) / (y1 - y0)) * img.h;
  if (u < 0 || v < 0 || u >= img.w || v >= img.h) return false;
  const k = (Math.floor(v) * img.w + Math.floor(u)) * 4;
  if (img.data[k + 3] < 8) return false;
  out[j] = img.data[k]; out[j + 1] = img.data[k + 1]; out[j + 2] = img.data[k + 2];
  return true;
}

const loading = new Map();
export const leftPhoto = () => $('photo-left')?.value || 'now';
export const rightPhoto = () => $('photo-right')?.value || 'now';
export const getPhoto = (id) => state.photos.get(id) || null;

// Charge la photo de la période demandée sur l'emprise courante (une seule fois par session et par période) ; résout avec l'image ou null
export function ensurePhoto(id = 'now') {
  if (state.photos.has(id)) return Promise.resolve(state.photos.get(id));
  const box = state.tileBox;
  if (!box) return Promise.resolve(null);
  if (loading.has(id)) return loading.get(id);
  const token = state.loadToken, { w, h } = imageSize(box), label = photoPeriod(id).label;
  status(id === 'now' ? "Chargement de l'orthophoto…" : `Chargement de la photo aérienne ${label}…`);
  const job = (async () => {
    try {
      const r = await fetch(photoUrl(id, box, w, h));
      if (!r.ok || !/image/.test(r.headers.get('content-type') || '')) throw new Error('HTTP ' + r.status);
      const bmp = await createImageBitmap(await r.blob());
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bmp, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data, cov = coverage(data);
      if (token !== state.loadToken) return null; // une autre session a pris le relais
      const img = { data, w, h, bbox: [...box], id, coverage: cov };
      state.photos.set(id, img);
      status(cov < 0.02 ? `Pas de photo aérienne ${label} sur cette zone : couleurs de classe à la place.` : id === 'now' ? `Orthophoto chargée (${w} × ${h} px).` : `Photo aérienne ${label} chargée (${w} × ${h} px, ${Math.round(cov * 100)} % couvert).`);
      hooks.render();
      return img;
    } catch (e) {
      console.warn(e);
      status('Photo aérienne indisponible : ' + e.message);
      return null;
    } finally { loading.delete(id); }
  })();
  loading.set(id, job);
  return job;
}

export function resetOrtho() { state.photos.clear(); loading.clear(); }

// Remplit les deux sélecteurs de période ; la photo de gauche n'est proposée que si la couleur « Orthophoto » est choisie
export function initPhotoSelectors() {
  for (const id of ['photo-left', 'photo-right']) for (const p of PHOTO_PERIODS) $(id).append(new Option(p.label, p.id));
  const sync = () => { const on = $('color').value === 'ortho'; $('photo-left-row').hidden = !on; $('photo-year-row').hidden = !on; $('lum-row').hidden = !on; };
  $('color').addEventListener('change', sync); sync();
  $('photo-year').oninput = () => { const p = PHOTO_PERIODS[+$('photo-year').value]; $('photo-year-v').textContent = p.label; $('photo-left').value = p.id; $('photo-left').onchange(); };
  $('photo-left').addEventListener('change', () => { const i = PHOTO_PERIODS.findIndex((p) => p.id === $('photo-left').value); $('photo-year').value = i; $('photo-year-v').textContent = PHOTO_PERIODS[i]?.label || ''; });
  $('photo-year-v').textContent = PHOTO_PERIODS[0].label;
  $('photo-left').onchange = () => { ensurePhoto(leftPhoto()).then(() => hooks.render()); hooks.render(); };
}

export function initLumFilter() {
  const upd = () => {
    const lo = +$('lum-lo').value, hi = +$('lum-hi').value;
    lumCur = [lo / 100, hi / 100];
    $('lum-lo-v').textContent = lo + ' %'; $('lum-hi-v').textContent = hi + ' %';
    hooks.render();
  };
  $('lum-lo').oninput = () => { if (+$('lum-lo').value > +$('lum-hi').value) $('lum-hi').value = $('lum-lo').value; upd(); };
  $('lum-hi').oninput = () => { if (+$('lum-hi').value < +$('lum-lo').value) $('lum-lo').value = $('lum-hi').value; upd(); };
}
