// Comparaison de deux zones : garde les indicateurs de la zone ouverte comme référence (stockage local), puis les confronte à une autre zone.
import { $, status } from './util.js';
import { state } from './state.js';
import { tr } from './i18n.js';
import { ensureData } from './opendata.js';
import { ensureBuildings } from './vectors.js';
import { compareRows, classShares } from './zonecore.js';

const KEY = 'lidarhd.zoneref';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };

async function snapshot() {
  const s = state.store, g = state.ground; if (!s) return null;
  const token = state.loadToken, [dvf, risk, sup, dpe] = await Promise.all(['dvf', 'risk', 'sup', 'dpe'].map(ensureData));
  const b = await ensureBuildings().catch(() => null);
  if (token !== state.loadToken) return null;
  let zMin = Infinity, zMax = -Infinity;
  if (g) for (const z of g.z) if (!Number.isNaN(z)) { if (z < zMin) zMin = z; if (z > zMax) zMax = z; }
  const sh = classShares(s.cls, s.n), oz = s.origin[2];
  const logements = Array.isArray(b) ? b.reduce((t, x) => t + (+x.logements || 0), 0) : NaN, fg = Number.isFinite(dpe?.fgShare) ? dpe.fgShare * 100 : NaN;
  return { logements, renov: (logements * fg) / 100, label: state.session?.label || '', zMin: zMin + oz, zMax: zMax + oz, veg: sh.veg, built: sh.built, buildings: Array.isArray(b) ? b.length : NaN, ppm2: dvf?.summary?.median, sales: dvf?.summary?.n, risks: risk?.items?.length, sup: sup?.items?.length, fg: Number.isFinite(dpe?.fgShare) ? dpe.fgShare * 100 : NaN };
}
function draw(ref, cur) {
  const t = $('zc-table'); t.replaceChildren();
  const head = t.insertRow(); for (const h of ['', 'Référence', 'Zone actuelle']) { const th = document.createElement('th'); th.textContent = tr(h); head.append(th); }
  for (const r of compareRows(ref, cur)) { const tr_ = t.insertRow(); r.forEach((v, i) => { const td = tr_.insertCell(); td.textContent = i === 0 ? tr(v) : v; }); }
  t.hidden = false;
}
export function resetZoneCompare() { if ($('zc-table')) { $('zc-table').hidden = true; $('zc-table').replaceChildren(); } }
export function initZoneCompare() {
  const upd = () => { const r = load(); $('zc-ref').textContent = r ? `${tr('Référence :')} ${r.label}` : tr('Aucune référence gardée.'); };
  $('zc-keep').onclick = async () => {
    $('zc-keep').disabled = true; status('Calcul des indicateurs de la zone…');
    const s = await snapshot(); $('zc-keep').disabled = false;
    if (!s) { status('Charge d\'abord une dalle.'); return; }
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { status('Stockage local plein : référence non enregistrée.'); return; }
    upd(); status('Zone gardée comme référence.');
  };
  $('zc-cmp').onclick = async () => {
    $('zc-cmp').disabled = true; status('Calcul des indicateurs de la zone…');
    const s = await snapshot(); $('zc-cmp').disabled = false;
    if (!s) { status('Charge d\'abord une dalle.'); return; }
    draw(load(), s); status('');
  };
  upd();
}
