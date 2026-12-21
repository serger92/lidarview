// Mode simple / expert du rail de sections. Logique pure : quelles sections montrer, et quel mode au premier lancement.
export const MODE_KEY = 'ui-mode';
// Sections du mode simple (« display » et « classes » sont la première et la dernière, sans identifiant dans la page)
export const SIMPLE = ['display', 'measure', 'analyses', 'sun', 'opendata', 'scenes3d', 'classes'];
export const sectionKey = (id, i, last) => id || (i === 0 ? 'display' : last ? 'classes' : 'section-' + i);
// Nouveau visiteur : simple. Qui a déjà utilisé la vue 3D (`known`) garde toutes ses sections.
export const initialMode = (saved, known) => (saved === 'simple' || saved === 'expert' ? saved : known ? 'expert' : 'simple');
// Une section hors du mode simple reste montrée tant qu'elle est ouverte (atteinte par la recherche d'outil)
export const sectionShown = (mode, key, current) => mode === 'expert' || current || SIMPLE.includes(key);
