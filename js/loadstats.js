// Statistiques de chargement : débit lissé sur les dernières secondes et temps restant estimé.
export function makeTracker(windowMs = 6000) {
  let samples = [];
  return {
    reset() { samples = []; },
    // t en ms, pts = points chargés ou en cours, r = avancement 0..1 ; renvoie { pts, rate (pts/s), eta (s ou null) }
    update(t, pts, r) {
      samples.push({ t, pts });
      while (samples.length > 2 && t - samples[0].t > windowMs) samples.shift();
      const a = samples[0], dt = (t - a.t) / 1000, rate = dt > 0.5 ? Math.max(0, (pts - a.pts) / dt) : 0;
      const eta = rate > 1 && r >= 0.03 && r < 1 ? (pts * (1 - r)) / r / rate : null;
      return { pts, rate, eta };
    },
  };
}
export function fmtEta(s) {
  if (s == null || !Number.isFinite(s)) return '';
  s = Math.max(1, Math.round(s));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min ${String(s % 60).padStart(2, '0')} s`;
}
export const fmtPts = (n, locale = 'fr') => (n >= 1e6 ? (n / 1e6).toLocaleString(locale, { maximumFractionDigits: 1 }) + ' M' : n >= 1e3 ? Math.round(n / 1e3).toLocaleString(locale) + ' k' : String(Math.round(n)));
// Ligne affichée dans la fenêtre d'attente
export function loadLine({ pts, rate, eta }, locale = 'fr') {
  let s = `${fmtPts(pts, locale)} points`;
  if (rate > 0) s += ` · ${fmtPts(rate, locale)} pts/s`;
  if (eta != null) s += ` · reste ≈ ${fmtEta(eta)}`;
  return s;
}
// Avancement 0..1 : part déjà chargée (ou en cours) de ce que la vue demandera. Le total visé est le budget de points,
// sauf quand la vue en demande moins (dalle peu détaillée à l'écran, petite dalle) : la barre atteint alors 100 % quand même.
// `floor` : valeur précédente, pour que la barre ne recule pas quand une nouvelle vague de nœuds est découverte.
export function progressOf({ loaded, inflight = 0, demand = 0, budget, total }, floor = 0) {
  const goal = Math.min(budget, total || budget, loaded + inflight + demand);
  const r = goal > 0 ? (loaded + inflight) / goal : 0;
  return Math.min(1, Math.max(floor, r));
}
// Message d'état pendant la pause imposée par le serveur (429 ou 503)
export const pauseLine = (ms) => `Serveur de l'IGN saturé : reprise dans ${Math.max(1, Math.floor(ms / 1000))} s…`;
// Compteurs réseau d'une session (state.session.net) : alimentés par les messages « opened », « done » et « throttled » des workers
export const newNet = () => ({ requests: 0, bytes: 0, cached: 0, throttled: 0, batches: 0, nodes: 0 });
