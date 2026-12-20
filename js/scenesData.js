// Scènes 3D enregistrées : dalles, caméra, réglages, filtres. Opérations pures (stockage injecté).
import { removePlace, renamePlace } from './placesData.js';

export const SCENES_KEY = 'lidarhd.scenes';
export const MAX_SCENES = 30;

const valid = (s) => s && typeof s.name === 'string' && Array.isArray(s.tiles) && s.tiles.length > 0 && s.tiles.every((t) => t && typeof t.id === 'string' && typeof t.source === 'string' && Array.isArray(t.bbox)) && s.view && typeof s.view === 'object';

export function loadScenes(storage) {
  try { const v = JSON.parse(storage.getItem(SCENES_KEY)); return Array.isArray(v) ? v.filter(valid) : []; } catch { return []; }
}
export function saveScenes(storage, list) {
  try { storage.setItem(SCENES_KEY, JSON.stringify(list)); return true; } catch { return false; }
}
export const addScene = (list, scene, max = MAX_SCENES) => [scene, ...list].slice(0, max);
export const removeScene = removePlace;
export const renameScene = renamePlace;
