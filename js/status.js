// État de l'application : version, navigateur, mémoire, cache. Tout est lu localement, rien n'est envoyé.
import { VERSION } from './version.js';
import { getLang } from './i18n.js';
import { perf, lastFps, deviceClassNow } from './perfcore.js';

const netLabel = () => { const c = navigator.connection; if (!c) return null; return [c.effectiveType, c.saveData ? 'éco. de données' : null].filter(Boolean).join(', ') || null; };

// Unités : o / Ko / Mo / Go en français, B / KB / MB / GB dans les autres langues
export const fmtBytes = (n, lang = 'fr') => {
  if (!Number.isFinite(n) || n < 0) return '—';
  const u = lang === 'fr' ? ['o', 'Ko', 'Mo', 'Go', 'To'] : ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
};

// Lignes [libellé, valeur] à partir de valeurs déjà lues (testable sans navigateur)
export function statusRows(e, lang = 'fr') {
  const rows = [['Version', e.version], ['Navigateur', e.browser || '—']];
  rows.push(['Rendu 3D', e.webgl || 'WebGL indisponible']);
  rows.push(['Cœurs de calcul', e.cores != null ? String(e.cores) : '—']);
  rows.push(['Mémoire de l\'appareil', e.deviceMemory != null ? `${e.deviceMemory} Go (approx.)` : '—']);
  if (e.heapUsed != null) rows.push(['Mémoire de la page', fmtBytes(e.heapUsed, lang)]);
  rows.push(['Stockage du navigateur', e.usage != null && e.quota != null ? `${fmtBytes(e.usage, lang)} utilisés sur ${fmtBytes(e.quota, lang)}` : '—']);
  rows.push(['Cache hors ligne', e.sw ? 'actif' : 'pas encore actif']);
  rows.push(['Connexion', e.online ? (e.net ? `en ligne (${e.net})` : 'en ligne') : 'hors ligne']);
  if (e.devClass) rows.push(['Classe de l\'appareil', ({ low: 'modeste', mid: 'intermédiaire', high: 'performant' })[e.devClass] || e.devClass]);
  rows.push(['Fluidité (derniers gestes)', e.fps != null ? `${Math.round(e.fps)} images/s` : 'pas encore mesurée']);
  return rows;
}

function webglName() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || 'WebGL';
  } catch { return null; }
}
const browserName = () => { const m = navigator.userAgent.match(/(Edg|Chrome|Firefox|Version)\/(\d+)/); return m ? `${({ Edg: 'Edge', Version: 'Safari' })[m[1]] || m[1]} ${m[2]}` : null; };

export async function readEnv() {
  deviceClassNow();
  let usage = null, quota = null;
  try { const est = await navigator.storage?.estimate?.(); usage = est?.usage ?? null; quota = est?.quota ?? null; } catch { /* non disponible */ }
  return { version: VERSION, browser: browserName(), webgl: webglName(), cores: navigator.hardwareConcurrency ?? null, deviceMemory: navigator.deviceMemory ?? null, heapUsed: performance.memory?.usedJSHeapSize ?? null, usage, quota, sw: !!navigator.serviceWorker?.controller, online: navigator.onLine, net: netLabel(), devClass: perf.cls, fps: lastFps() };
}

export async function renderStatus(table) {
  const rows = statusRows(await readEnv(), getLang());
  table.replaceChildren(...rows.map(([k, v]) => { const tr = document.createElement('tr'), a = document.createElement('td'), b = document.createElement('td'); a.textContent = k; b.textContent = v; tr.append(a, b); return tr; }));
}
