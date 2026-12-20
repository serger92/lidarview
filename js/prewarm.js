// Préchauffage du cache : ouvre en arrière-plan (un worker, une dalle à la fois) les dalles survolées ou sélectionnées,
// pour que leur en-tête et leur hiérarchie soient déjà dans IndexedDB quand on clique « Charger ».
const MAX_PER_PAGE = 40; // on ménage le serveur IGN (limitation de débit)
const done = new Set(), queue = [];
let worker = null, busy = false;

function pump() {
  if (busy || !queue.length) return;
  const t = queue.shift();
  busy = true;
  worker.postMessage({ type: 'open', tileId: 'pre:' + t.id, source: t.source });
}

export function prewarm(tile) {
  if (!tile?.source || done.has(tile.id) || done.size >= MAX_PER_PAGE) return;
  done.add(tile.id);
  queue.push(tile);
  if (!worker) {
    worker = new Worker(new URL('../worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { if (data.type === 'opened' || data.type === 'fatal') { busy = false; pump(); } };
    worker.onerror = () => { busy = false; };
  }
  pump();
}
