// Annuler / rétablir pour une liste de points posés au clic (mesures, tracés) : pile des points retirés, vidée dès qu'un nouveau point est posé.
export function pointHistory() {
  let gone = [];
  return {
    added() { gone = []; }, // un nouveau point invalide ce qui pouvait être rétabli
    clear() { gone = []; },
    undo(list) { if (!list.length) return false; gone.push(list.pop()); return true; },
    redo(list) { if (!gone.length) return false; list.push(gone.pop()); return true; },
    canRedo: () => gone.length > 0,
  };
}
// Raccourci clavier : 'undo' (Ctrl/Cmd+Z, Retour arrière), 'redo' (Ctrl/Cmd+Maj+Z, Ctrl+Y) ou null
export function undoKey(e) {
  const mod = e.ctrlKey || e.metaKey, k = (e.key || '').toLowerCase();
  if (mod && k === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (mod && k === 'y') return 'redo';
  if (!mod && !e.altKey && e.key === 'Backspace') return 'undo';
  return null;
}
