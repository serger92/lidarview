// Options avancées de la vue 3D : réglages partagés (state.adv) et calculs purs (palettes, éclairage par normales, étirement vertical).
import { state } from './state.js';
import { RAMPS, RAMPS_SAFE } from './colors.js';
import { buildDsm } from './shadow.js';

export const DEFAULTS = {
  fov: 50, lockTilt: false, lockRot: false, inertia: 0, zoomSpeed: 0.01, rotSens: 1,
  shape: 'round', sizeMode: 'screen', sizeMeters: 0.3,
  edlRadius: 1.4, light: false, lightAz: 315, lightEl: 45, ambient: 0.45,
  bright: 1, contrast: 1, sat: 1, gamma: 1,
  ramp: 'default', altOn: false, altLo: 0, altHi: 0,
  outliers: true, isoNoise: false, intOn: false, intLo: 0, intHi: 100, retMode: 'all', angMax: 90,
  nearCut: 0, farCut: 0, vegZ: 1, bldZ: 1,
  grid: false, box: false, axes: false,
  bg: 'gradient', bgColor: '#101820',
  quality: false, qualityFrac: 0.3, fps: false, dof: 0, dofFocus: 1,
};
state.adv = { ...DEFAULTS };
export const adv = state.adv;

// Palettes continues (7 repères, de 0 à 1)
export const PALETTES = {
  turbo: [[48, 18, 59], [70, 107, 227], [27, 207, 212], [97, 252, 108], [210, 233, 53], [251, 128, 34], [122, 4, 3]],
  viridis: [[68, 1, 84], [70, 50, 127], [54, 92, 141], [39, 127, 142], [31, 161, 135], [74, 193, 109], [253, 231, 37]],
  magma: [[0, 0, 4], [40, 17, 89], [101, 25, 110], [159, 42, 99], [212, 72, 66], [249, 142, 9], [252, 253, 191]],
  gray: [[20, 20, 20], [60, 60, 60], [100, 100, 100], [140, 140, 140], [180, 180, 180], [215, 215, 215], [250, 250, 250]],
};

// Rampe d'un mode ('height' | 'agl' | 'slope') : défaut (ou palette sûre), ou la palette choisie étalée sur le même domaine
export function rampOf(mode, safe) {
  const base = (safe ? RAMPS_SAFE : RAMPS)[mode];
  if (!base || adv.ramp === 'default' || !PALETTES[adv.ramp]) return base;
  const P = PALETTES[adv.ramp], a = base.stops[0][0], b = base.stops[base.stops.length - 1][0];
  return { ...base, stops: P.map((c, i) => [a + ((b - a) * i) / (P.length - 1), c]) };
}

// Bornes d'altitude relatives de la rampe « altitude » : celles du nuage, ou celles réglées à la main (en m, IGN69)
export function heightRange(s) {
  if (adv.altOn && adv.altHi > adv.altLo) return [adv.altLo - s.origin[2], adv.altHi - s.origin[2]];
  return [s.zMin, s.zMax];
}

// Direction de la lumière et référence « sol plat », constantes pour tout un rendu : azimut az (° depuis le nord), élévation el (°)
export function lightDir(az, el, ambient) {
  const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180, lz = Math.sin(e);
  return { lx: Math.sin(a) * Math.cos(e), ly: Math.cos(a) * Math.cos(e), lz, ambient, ref: ambient + (1 - ambient) * Math.max(0.2, lz) }; // un sol plat vaut 1
}
// Facteur d'éclairage (autour de 1) d'une surface de normale (nx, ny, nz) sous la lumière L = lightDir(…)
export const litFactor = (L, nx, ny, nz) => Math.min(1.5, (L.ambient + (1 - L.ambient) * Math.max(0, nx * L.lx + ny * L.ly + nz * L.lz)) / L.ref);
// Même calcul en un appel (lumière recalculée à chaque fois : hors des boucles par point, préférer lightDir + litFactor)
export const lightFactor = (nx, ny, nz, az, el, ambient) => litFactor(lightDir(az, el, ambient), nx, ny, nz);

// Normale unitaire d'une grille d'altitudes (différences centrées), écrite dans out[0..2] ; sol plat hors grille
export function gridNormalInto(d, x, y, out) {
  const cx = Math.floor(x / d.cell) + d.N, cy = Math.floor(y / d.cell) + d.N;
  if (cx < 1 || cy < 1 || cx >= d.W - 1 || cy >= d.W - 1) { out[0] = 0; out[1] = 0; out[2] = 1; return out; }
  const k = cy * d.W + cx, dx = (d.z[k + 1] - d.z[k - 1]) / (2 * d.cell), dy = (d.z[k + d.W] - d.z[k - d.W]) / (2 * d.cell), n = Math.hypot(dx, dy, 1);
  out[0] = -dx / n; out[1] = -dy / n; out[2] = 1 / n;
  return out;
}
// Normale unitaire [nx, ny, nz] (nouveau tableau à chaque appel : hors des boucles par point, préférer gridNormalInto)
export const gridNormal = (d, x, y) => gridNormalInto(d, x, y, [0, 0, 0]);

// Grille de surface fine (1,5 m) pour l'éclairage, reconstruite quand le nuage a beaucoup grandi
let lg = null;
export function lightGrid(s, g) {
  if (lg && lg.src === s.pos && s.n <= lg.n * 1.3 + 1000) return lg.grid;
  const cell = 1.5, N = Math.ceil(s.radius / cell) + 2, W = 2 * N;
  lg = { src: s.pos, n: s.n, grid: buildDsm(s, { cell, N, W, z: new Float32Array(W * W).fill(NaN), fallback: g?.fallback ?? s.zMin }) };
  return lg.grid;
}
export const resetLightGrid = () => { lg = null; };

// Étirement vertical d'une classe : l'altitude au-dessus du sol est multipliée par f
export const stretchZ = (z, ground, f) => ground + (z - ground) * f;

// Part des points gardée selon le mode des retours : 'all' | 'first' | 'last' | 'single' | 'multi' ; ret = retour (bits 0-3) + nombre de retours (bits 4-7)
export function keepReturn(ret, mode) {
  if (mode === 'all') return true;
  const r = ret & 15, n = ret >> 4;
  if (!n) return mode === 'all'; // retours inconnus : on ne peut pas filtrer
  return mode === 'first' ? r === 1 : mode === 'last' ? r === n : mode === 'single' ? n === 1 : n > 1;
}

// Signature de tout ce qui change les points construits (couleurs, positions, filtres)
export const advSig = () => JSON.stringify([adv.ramp, adv.altOn && [adv.altLo, adv.altHi], adv.light && [adv.lightAz, adv.lightEl, adv.ambient], adv.vegZ, adv.bldZ, adv.intOn && [adv.intLo, adv.intHi], adv.retMode, adv.angMax, adv.outliers, adv.isoNoise]);
