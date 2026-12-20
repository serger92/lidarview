// Comparaison de deux zones : mise en forme des indicateurs d'un instantané. Logique pure.
const f1 = (v, u = '') => (Number.isFinite(v) ? `${v.toFixed(1).replace('.', ',')}${u}` : '—');
const f0 = (v, u = '') => (Number.isFinite(v) ? `${Math.round(v).toLocaleString('fr-FR')}${u}` : '—');
// Lignes [libellé, valeur] d'un instantané { label, zMin, zMax, veg, built, buildings, ppm2, sales, risks, sup, fg }
export function zoneRows(s) {
  return [
    ['Zone', s.label || '—'], ['Altitude du sol', Number.isFinite(s.zMin) ? `${f0(s.zMin)} à ${f0(s.zMax)} m` : '—'], ['Végétation', f1(s.veg, ' %')], ['Bâti (nuage)', f1(s.built, ' %')],
    ['Bâtiments (BD TOPO)', f0(s.buildings)], ['Prix médian', f0(s.ppm2, ' €/m²')], ['Ventes recensées', f0(s.sales)], ['Éléments de risque', f0(s.risks)], ['Servitudes', f0(s.sup)], ['DPE F et G', f1(s.fg, ' %')],
    ['Logements (BD TOPO)', f0(s.logements)], ['Logements F et G estimés', f0(s.renov)],
  ];
}
// Tableau [libellé, référence, actuelle] ; ref peut être null
export function compareRows(ref, cur) {
  const a = ref ? zoneRows(ref) : null, b = zoneRows(cur);
  return b.map(([k, v], i) => [k, a ? a[i][1] : '—', v]);
}
// Parts (%) de végétation et de bâti dans un nuage classé (classes ASPRS 3-5 et 6)
export function classShares(cls, n) {
  let veg = 0, built = 0;
  for (let i = 0; i < n; i++) { const c = cls[i]; if (c >= 3 && c <= 5) veg++; else if (c === 6) built++; }
  return { veg: n ? (100 * veg) / n : NaN, built: n ? (100 * built) / n : NaN };
}
