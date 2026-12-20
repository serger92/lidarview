// Position du soleil (algorithme NOAA simplifié, sans réfraction) et heure légale française. Logique pure.
const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;

// date : instant (Date ou ms UTC) ; lat, lon en degrés (est positif). Renvoie { azimuth (° depuis le nord, sens horaire), elevation (°) }
export function sunPosition(date, lat, lon) {
  const ms = +date, jd = ms / 86400000 + 2440587.5, T = (jd - 2451545) / 36525;
  const L0 = (280.46646 + T * (36000.76983 + 0.0003032 * T)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T), Mr = rad(M);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * Mr) * (0.019993 - 0.000101 * T) + Math.sin(3 * Mr) * 0.000289;
  const omega = 125.04 - 1934.136 * T, lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(rad(omega));
  const eps = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(rad(omega));
  const decl = Math.asin(Math.sin(rad(eps)) * Math.sin(rad(lambda)));
  const y = Math.tan(rad(eps) / 2) ** 2, L0r = rad(L0);
  const eqTime = 4 * deg(y * Math.sin(2 * L0r) - 2 * e * Math.sin(Mr) + 4 * e * y * Math.sin(Mr) * Math.cos(2 * L0r) - 0.5 * y * y * Math.sin(4 * L0r) - 1.25 * e * e * Math.sin(2 * Mr));
  const minutesUtc = (((ms / 60000) % 1440) + 1440) % 1440;
  const tst = (minutesUtc + eqTime + 4 * lon + 1440 * 4) % 1440, H = rad(tst / 4 - 180), phi = rad(lat);
  const cosZ = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(H);
  const zen = Math.acos(Math.min(1, Math.max(-1, cosZ)));
  const cosAz = (Math.sin(phi) * Math.cos(zen) - Math.sin(decl)) / (Math.cos(phi) * Math.sin(zen) || 1e-9);
  const a = deg(Math.acos(Math.min(1, Math.max(-1, cosAz))));
  return { azimuth: H > 0 ? (a + 180) % 360 : (540 - a) % 360, elevation: 90 - deg(zen) };
}

// Heure d'été européenne : du dernier dimanche de mars 01:00 UTC au dernier dimanche d'octobre 01:00 UTC
const lastSunday = (year, month) => { const d = new Date(Date.UTC(year, month + 1, 0, 1)); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return +d; };
export const isParisDst = (ms) => { const y = new Date(ms).getUTCFullYear(); return ms >= lastSunday(y, 2) && ms < lastSunday(y, 9); };

// Heure légale de Paris (décimale, ex. 14.5) à une date « AAAA-MM-JJ » → instant UTC (ms)
export function parisToUtc(dateStr, hour) {
  const [y, m, d] = dateStr.split('-').map(Number), base = Date.UTC(y, m - 1, d) + hour * 3600000;
  return isParisDst(base - 2 * 3600000) ? base - 2 * 3600000 : base - 3600000;
}
