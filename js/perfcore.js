// Adaptation à l'appareil : classe de l'appareil, budget de points de départ et réduction automatique quand la vue 3D rame. Logique pure.

// État partagé (écrit par perf.js, lu par l'état de l'application et le chargeur)
export const perf = { cls: 'high', samples: [], reductions: 0, auto: true };
export const readDevice = () => ({ cores: navigator.hardwareConcurrency ?? null, memory: navigator.deviceMemory ?? null, width: innerWidth, coarse: !!matchMedia?.('(pointer: coarse)').matches });
export const deviceClassNow = () => (perf.cls = deviceClass(readDevice()));
export const lastFps = () => median(perf.samples);

export const BUDGETS = [500000, 2000000, 6000000, 15000000]; // valeurs de la liste « Budget points »
export const START = { low: 500000, mid: 2000000, high: null }; // budget de départ (null : celui de la page)
export const CAP = { low: 2000000, mid: 6000000, high: 15000000 }; // plafond du budget adapté au nombre de dalles

// e : { cores, memory (Go), width (px), coarse (écran tactile principal) } ; valeurs absentes = inconnues
export function deviceClass(e) {
  const low = (e.memory != null && e.memory <= 2) || (e.cores != null && e.cores <= 2);
  if (low) return 'low';
  if (e.coarse || (e.width != null && e.width <= 820) || (e.memory != null && e.memory <= 4) || (e.cores != null && e.cores <= 4)) return 'mid';
  return 'high';
}
// Budget choisi automatiquement pour n dalles, sans dépasser le plafond de la classe
export const autoBudget = (nTiles, cls) => Math.min(nTiles >= 16 ? 15000000 : nTiles >= 4 ? 6000000 : 2000000, CAP[cls] ?? CAP.high);
// Palier inférieur de la liste (null s'il n'y en a plus)
export const stepDown = (budget) => { const lower = BUDGETS.filter((b) => b < budget); return lower.length ? lower[lower.length - 1] : null; };
export const memoryPressure = (used, limit, share = 0.85) => Number.isFinite(used) && Number.isFinite(limit) && limit > 0 && used / limit > share;

// Gouverneur : `need` mesures consécutives sous `min` images/s (pendant un geste) déclenchent une réduction, puis le compteur repart de zéro
export function createGovernor({ min = 15, need = 4 } = {}) {
  let low = 0, last = null;
  return {
    push(fps) { last = fps; low = fps < min ? low + 1 : 0; if (low >= need) { low = 0; return true; } return false; },
    reset() { low = 0; },
    get last() { return last; },
    get streak() { return low; },
  };
}
// Médiane des dernières mesures d'images par seconde
export const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
