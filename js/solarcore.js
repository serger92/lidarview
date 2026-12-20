// Potentiel solaire photovoltaïque d'un toit : ordres de grandeur, pas une étude de faisabilité. Logique pure, sans interface.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Part de l'irradiation du plan optimal reçue par un pan de facteur géométrique f (0..1, cosinus de l'angle avec le pan idéal).
// Le cosinus seul sous-estime : la lumière diffuse du ciel (≈ un bon tiers du total en France) éclaire aussi les pans mal orientés.
// Approximation linéaire 0,36 + 0,64 × f : toit plat (f ≈ 0,82) → ≈ 0,885 ; pan nord à 35° (f ≈ 0,34) → ≈ 0,58 ; pan idéal → 1.
export function yieldFactor(f) {
  return Number.isFinite(f) ? clamp(0.36 + 0.64 * f, 0, 1) : 0;
}

// Irradiation annuelle (kWh/m²) sur le plan optimal (plein sud, ≈ 35°) d'après l'irradiation horizontale : ≈ +13 % en France métropolitaine
export const optimalIrradiation = (ghi) => ghi * 1.13;

// Irradiation horizontale annuelle (kWh/m²) estimée d'après la latitude seule : repli quand la mesure manque.
// Repères = ordres de grandeur pour la France métropolitaine (du nord au sud) ; l'altitude, la nébulosité locale et la longitude sont ignorées.
const GHI_LAT = [[42, 1600], [43.5, 1550], [45, 1350], [47, 1250], [49, 1150], [51, 1050]];
export function ghiFromLatitude(lat) {
  const t = GHI_LAT, n = t.length;
  if (!(lat > t[0][0])) return t[0][1];
  if (lat >= t[n - 1][0]) return t[n - 1][1];
  let i = 1; while (lat > t[i][0]) i++;
  const [a, va] = t[i - 1], [b, vb] = t[i];
  return va + ((vb - va) * (lat - a)) / (b - a);
}

// Hypothèses par défaut : moitié du toit équipable, 200 W crête par m² de panneau, rendement global du système (onduleur, câbles, température) 80 %
export const YIELD_OPTS = { cover: 0.5, eff: 0.2, pr: 0.8 };

// Puissance installable (kWc) et production annuelle (kWh) d'un toit. roofArea : surface réelle (m²) ; fMean : facteur géométrique moyen ;
// shade : part d'ensoleillement conservée malgré les masques (1 = aucun) ; hOpt : irradiation annuelle sur le plan optimal (kWh/m²).
export function roofYield({ roofArea, fMean, shade = 1 }, hOpt, opts = {}) {
  const { cover, eff, pr } = { ...YIELD_OPTS, ...opts }, kwp = roofArea * cover * eff;
  return { kwp, kwh: kwp * hOpt * pr * yieldFactor(fMean) * shade };
}

// Facteur géométrique moyen des cellules d'un toit ({ f }) ; valeurs non finies ignorées, aucune cellule → 0
export function meanFactor(cells) {
  let s = 0, n = 0;
  for (const c of cells || []) if (Number.isFinite(c.f)) { s += c.f; n++; }
  return n ? s / n : 0;
}

// Part de la production conservée quand le toit ne voit le soleil que « hours » sur « maxHours » possibles sans masque.
// Seul le rayonnement direct est coupé par un masque ; le diffus reste : on ne retire donc que 70 % de la part d'ombre, bornée à [0,3 ; 1].
export function shadeFactor(hours, maxHours) {
  if (!(maxHours > 0) || !Number.isFinite(hours)) return 1;
  return clamp(1 - 0.7 * (1 - hours / maxHours), 0.3, 1);
}

// Cellules du DSM appartenant à chaque toit : owner[k] = rang du toit + 1 (0 = aucun). roofs : [{ cells: [{ x, y }] }] ; dsm : { cell, N, W }.
// Une cellule du DSM revient au premier toit qui la touche, et seulement s'il y pose au moins « min » cellules (sur 16 pour 1 m dans 4 m) :
// un arbre ou un voisin qui effleure le bord n'est pas pris pour le toit.
export function roofOwners(roofs, dsm, min = 4) {
  const { cell, N, W } = dsm, owner = new Int32Array(W * W), cnt = new Uint16Array(W * W);
  (roofs || []).forEach((r, i) => {
    for (const c of r.cells || []) {
      const cx = Math.floor(c.x / cell) + N, cy = Math.floor(c.y / cell) + N;
      if (cx < 0 || cy < 0 || cx >= W || cy >= W) continue;
      const k = cy * W + cx; if (!owner[k]) owner[k] = i + 1;
      if (owner[k] === i + 1 && cnt[k] < 65535) cnt[k]++;
    }
  });
  for (let k = 0; k < owner.length; k++) if (cnt[k] < min) owner[k] = 0;
  return owner;
}

// Moyenne d'une grille (total) sur les cellules du DSM couvertes par un toit : celles qu'il possède (owner[k] === id), ou toutes celles qu'il touche
// s'il n'en possède aucune (petit toit, à cheval sur des cellules) ; null si le toit est hors grille.
export function roofMean(cells, dsm, total, owner = null, id = 0) {
  const { cell, N, W } = dsm, seen = new Set(); let sum = 0, own = 0, sumOwn = 0;
  for (const c of cells || []) {
    const cx = Math.floor(c.x / cell) + N, cy = Math.floor(c.y / cell) + N;
    if (cx < 0 || cy < 0 || cx >= W || cy >= W) continue;
    const k = cy * W + cx; if (seen.has(k)) continue;
    seen.add(k); sum += total[k];
    if (owner && id && owner[k] === id) { own++; sumOwn += total[k]; }
  }
  return own ? sumOwn / own : seen.size ? sum / seen.size : null;
}

// Part du toit entier réellement équipée : la part demandée, plafonnée à la partie bien exposée quand les panneaux y sont cantonnés (good)
export function effectiveCover(cover, roofArea, goodArea, good) {
  const c = clamp(Number.isFinite(cover) ? cover : 0, 0, 1);
  if (!good) return c;
  return roofArea > 0 && goodArea > 0 ? Math.min(c, goodArea / roofArea) : 0;
}

// Irradiation horizontale annuelle (kWh/m²) d'après des sommes journalières en MJ/m² (1 kWh = 3,6 MJ), ramenée à 365,25 jours.
// Valeurs non finies ignorées ; moins de 300 jours valides → null (année trop incomplète).
export function annualGhi(daily) {
  let s = 0, n = 0;
  for (const v of daily || []) if (typeof v === 'number' && Number.isFinite(v)) { s += v; n++; }
  return n < 300 ? null : ((s / 3.6) * 365.25) / n;
}

// ---------- Simulation d'un toit : réglages libres, répartition mensuelle ----------
export const GOOD_F = 0.75; // facteur géométrique à partir duquel une cellule de toit est « bien exposée »
export const PANEL_AREA = 1.9; // m² d'un panneau courant (≈ 400 Wc à ≈ 210 W/m²)
export const HOME_KWH = 4500; // consommation électrique annuelle d'un foyer (kWh) : simple repère

// Simulation d'une installation : area = surface disponible (m²), f = facteur géométrique moyen de cette surface, shade = part conservée malgré les masques.
// cover = part équipée (0..1), wm2 = puissance crête des panneaux (W/m²), pr = rendement du système (0..1).
// Renvoie la surface équipée, la puissance (kWc), la production (kWh/an), le nombre indicatif de panneaux de 1,9 m² et leur puissance unitaire (Wc),
// la production spécifique (kWh/kWc) et l'équivalent en foyers.
export function simulateRoof({ area, f, shade = 1 }, hOpt, { cover = 0.5, wm2 = 200, pr = 0.8 } = {}) {
  const a = area > 0 ? area : 0, c = clamp(Number.isFinite(cover) ? cover : 0, 0, 1), w = wm2 > 0 ? wm2 : 0;
  const { kwp, kwh } = roofYield({ roofArea: a, fMean: f, shade }, hOpt > 0 ? hOpt : 0, { cover: c, eff: w / 1000, pr: clamp(Number.isFinite(pr) ? pr : 0, 0, 1) });
  return { used: a * c, kwp, kwh, panels: Math.floor((a * c) / PANEL_AREA + 1e-9), panelWp: w * PANEL_AREA, specific: kwp > 0 ? kwh / kwp : 0, homes: kwh / HOME_KWH };
}

// Valeur annuelle de la production (€) : la part autoconsommée (self, 0..1) évite un achat au prix du kWh, le surplus est revendu au tarif feed.
// Ordre de grandeur : ni coût d'installation, ni abonnement, ni évolution des prix.
export function savings(kwh, { price = 0.2, self = 0.4, feed = 0.04 } = {}) {
  const k = kwh > 0 ? kwh : 0, s = clamp(Number.isFinite(self) ? self : 0, 0, 1);
  const saved = k * s * (price > 0 ? price : 0), sold = k * (1 - s) * (feed > 0 ? feed : 0);
  return { saved, sold, total: saved + sold };
}

// Irradiation horizontale de chaque mois (12 totaux en kWh/m²) d'après des valeurs journalières en MJ/m² datées « AAAA-MM-JJ ».
// Un mois incomplet est extrapolé à son nombre de jours ; valeurs non finies ou négatives ignorées ; un mois avec moins de minDays jours valides → null.
export function monthlyGhi(dates, daily, minDays = 20) {
  const sum = new Float64Array(12), cnt = new Uint16Array(12), len = new Uint8Array(12);
  for (let i = 0, n = Math.min(dates?.length || 0, daily?.length || 0); i < n; i++) {
    const v = daily[i], d = /^(\d{4})-(\d{2})-\d{2}/.exec(dates[i] || ''), m = d ? +d[2] - 1 : -1;
    if (m < 0 || m > 11 || typeof v !== 'number' || !Number.isFinite(v) || v < 0) continue;
    sum[m] += v; cnt[m]++; len[m] ||= new Date(Date.UTC(+d[1], m + 1, 0)).getUTCDate();
  }
  const out = [];
  for (let m = 0; m < 12; m++) { if (cnt[m] < minDays) return null; out.push(((sum[m] / 3.6) * len[m]) / cnt[m]); }
  return out;
}

// 12 valeurs positives → 12 parts de somme 1 ; null si la liste n'a pas 12 valeurs finies ou si le total est nul
export function toShares(months) {
  if (!Array.isArray(months) || months.length !== 12 || months.some((v) => !Number.isFinite(v) || v < 0)) return null;
  const s = months.reduce((a, v) => a + v, 0);
  return s > 0 ? months.map((v) => v / s) : null;
}

// Parts mensuelles de l'irradiation horizontale annuelle estimées d'après la latitude seule (repli sans mesure) : 12 valeurs de somme 1.
// APPROXIMATION : interpolation entre deux profils types de la France métropolitaine (kWh/m² par mois, ordres de grandeur) : littoral méditerranéen (43° N)
// et extrême nord (50,5° N). Les hivers sont proportionnellement plus pauvres au nord (jours courts, ciel couvert) : profil plus contrasté.
// La nébulosité locale, l'altitude et la longitude sont ignorées.
const SHARE_S = [55, 75, 125, 155, 190, 210, 225, 195, 145, 95, 60, 48], SHARE_N = [22, 40, 80, 120, 150, 158, 160, 135, 95, 55, 27, 17];
export function monthlyShares(lat) {
  const t = clamp(((Number.isFinite(lat) ? lat : 46.5) - 43) / 7.5, 0, 1), a = toShares(SHARE_S), b = toShares(SHARE_N);
  return toShares(a.map((v, m) => v + (b[m] - v) * t));
}

// Inclinaison moyenne d'un ensemble de cellules de toit ({ slope en °, asp = azimut de la descente en ° ou null si plat }) :
// cosT = cosinus moyen de la pente, south = composante moyenne de la normale vers le sud (positive : pan tourné vers le sud, négative : vers le nord).
// Aucune cellule → toit plat.
export function tiltMean(cells) {
  let c = 0, s = 0, n = 0;
  for (const q of cells || []) {
    if (!Number.isFinite(q.slope)) continue;
    const t = (q.slope * Math.PI) / 180; c += Math.cos(t); n++;
    if (q.asp != null && Number.isFinite(q.asp)) s -= Math.sin(t) * Math.cos((q.asp * Math.PI) / 180);
  }
  return n ? { cosT: c / n, south: s / n } : { cosT: 1, south: 0 };
}

// Rapport approché entre l'énergie reçue par un pan incliné et par l'horizontale pour le mois m (0..11) à la latitude lat.
// Modèle volontairement simple : le rayonnement direct est évalué au midi solaire du milieu du mois (hauteur du soleil h = 90° − latitude + déclinaison),
// où pan/horizontale = cosT + south / tan h ; le diffus (≈ 45 % du total, part supposée constante) ne dépend que de la part de ciel vue, (1 + cosT) / 2.
// Conséquence : un pan tourné vers le sud gagne en hiver (soleil bas) et perd un peu en été ; un pan nord fait l'inverse. Les orientations est et ouest,
// neutres à midi, ne sont pas distinguées de l'horizontale. Sert uniquement à répartir un total annuel entre les mois.
const MID_DAY = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349], DIFFUSE = 0.45;
export function tiltWeight(m, lat, cosT = 1, south = 0) {
  const decl = 23.45 * Math.sin((2 * Math.PI * (284 + MID_DAY[m])) / 365), h = (clamp(90 - lat + decl, 8, 90) * Math.PI) / 180;
  return (1 - DIFFUSE) * Math.max(0, cosT + south / Math.tan(h)) + (DIFFUSE * (1 + cosT)) / 2;
}

// Production de chaque mois (12 valeurs, kWh) : le total annuel kwh est réparti selon les parts mensuelles de l'irradiation horizontale (shares,
// 12 valeurs ; liste invalide → monthlyShares(lat)), pondérées par tiltWeight pour l'inclinaison du toit. Le total annuel est conservé exactement
// (à l'arrondi près) : seule la répartition change. Production nulle ou non finie → 12 zéros.
export function monthlyYield(kwh, shares, lat, cosT = 1, south = 0) {
  const la = Number.isFinite(lat) ? lat : 46.5, sh = toShares(shares) || monthlyShares(la), w = sh.map((v, m) => v * tiltWeight(m, la, cosT, south));
  const s = w.reduce((a, v) => a + v, 0);
  return kwh > 0 && Number.isFinite(kwh) && s > 0 ? w.map((v) => (kwh * v) / s) : new Array(12).fill(0);
}
