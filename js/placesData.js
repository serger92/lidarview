// Lieux enregistrés : opérations pures sur la liste (le stockage est injecté, donc testable sans navigateur).
export const KEY = 'lidarhd.places';
export const MAX_PLACES = 100;

export function loadPlaces(storage) {
  try { const v = JSON.parse(storage.getItem(KEY)); return Array.isArray(v) ? v.filter((p) => p && Array.isArray(p.center) && typeof p.name === 'string') : []; } catch { return []; }
}
export function savePlaces(storage, list) {
  try { storage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; }
}
// Ajoute en tête ; au-delà de `max`, les plus anciens sont oubliés
export const addPlace = (list, place, max = MAX_PLACES) => [place, ...list].slice(0, max);
export const removePlace = (list, id) => list.filter((p) => p.id !== id);
export const renamePlace = (list, id, name) => (name.trim() ? list.map((p) => (p.id === id ? { ...p, name: name.trim() } : p)) : list);
