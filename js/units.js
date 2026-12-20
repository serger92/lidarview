// Unités d'affichage (longueurs en mètres ou pieds, pentes en degrés ou pourcentage). Les calculs restent en mètres ; seul l'affichage change.
export const FT = 3.28084;
export const prefs = { length: 'm', slope: 'deg' };
const KEY = 'units';

export function loadUnits() {
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* données invalides : valeurs par défaut */ }
  if (prefs.length !== 'ft') prefs.length = 'm';
  if (prefs.slope !== 'pct') prefs.slope = 'deg';
}
export function setUnits(p) {
  Object.assign(prefs, p);
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}

// Une valeur absente ou non finie (null, NaN) s'affiche « — ».
// Longueur : « 12.3 m », « 1.20 km », « 40.4 ft », « 1.20 mi »
export function fmtLen(v, unit = prefs.length) {
  if (!Number.isFinite(v)) return '—';
  if (unit === 'ft') { const f = v * FT; return f >= 5280 ? (f / 5280).toFixed(2) + ' mi' : f.toFixed(1) + ' ft'; }
  return v >= 1000 ? (v / 1000).toFixed(2) + ' km' : v.toFixed(1) + ' m';
}
// Altitude, hauteur, dénivelé (toujours dans la petite unité) avec d décimales
export const fmtM = (v, d = 1, unit = prefs.length) => (!Number.isFinite(v) ? '—' : unit === 'ft' ? (v * FT).toFixed(d) + ' ft' : v.toFixed(d) + ' m');
// Surface : « 120 m² », « 1.50 ha », « 1292 ft² », « 2.5 ac »
export function fmtArea(v, unit = prefs.length) {
  if (!Number.isFinite(v)) return '—';
  if (unit === 'ft') { const f = v * FT * FT; return f >= 43560 ? (f / 43560).toFixed(2) + ' ac' : f.toFixed(0) + ' ft²'; }
  return v >= 10000 ? (v / 10000).toFixed(2) + ' ha' : v.toFixed(0) + ' m²';
}
// Pente donnée en pourcentage : la préférence d'abord, l'autre entre parenthèses (« 3,7° (6,4 %) »)
export function fmtSlope(percent, slope = prefs.slope) {
  if (percent == null || Number.isNaN(percent)) return '—';
  const sign = percent >= 0 ? '+' : '−', pct = Math.abs(percent).toFixed(1).replace('.', ',') + ' %', deg = Math.abs((Math.atan(percent / 100) * 180) / Math.PI).toFixed(1).replace('.', ',') + '°';
  return slope === 'pct' ? `${sign}${pct} (${deg})` : `${sign}${deg} (${pct})`;
}
