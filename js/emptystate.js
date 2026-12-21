// États d'attente des sections : tant que le sol n'est pas estimé, les sections qui s'en servent affichent une note claire
// (au lieu d'un message d'erreur gris après un clic). Elle disparaît toute seule dès que le sol est prêt.
import { state } from './state.js';

// sections de la vue 3D qui ont besoin du sol estimé (mesures de hauteur, bâtiments, relief, arbres, tracés…)
export const NEEDS_GROUND = ['measure', 'analyses', 'reliefwater', 'terrainx', 'landscape', 'terrain', 'sun', 'walk', 'trail', 'earthwork', 'trees', 'pools', 'roofs', 'massing', 'tour', 'flight'];

// Vrai quand la section doit afficher la note : une scène est ouverte (ou en cours de chargement) mais le sol manque encore.
export const waiting = (s) => !!(s && (s.store || s.session) && !s.ground);

export function initEmptyState() {
  const notes = [];
  for (const id of NEEDS_GROUND) {
    const d = document.getElementById(id), sum = d?.querySelector(':scope > summary');
    if (!sum) continue;
    const n = document.createElement('div');
    n.className = 'sec-wait'; n.hidden = true; n.setAttribute('role', 'status');
    n.innerHTML = '<span class="lp-spin" aria-hidden="true"></span><span>Le sol est en cours d\'estimation : cette section sera prête dans quelques secondes.</span>';
    sum.after(n); notes.push(n);
  }
  let last = null;
  const tick = () => { const w = waiting(state); if (w !== last) { last = w; for (const n of notes) n.hidden = !w; } };
  setInterval(tick, 600); tick();
}
