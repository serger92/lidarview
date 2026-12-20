// Sections d'analyses du rapport imprimable. Logique pure.
// Pure. Sections d'analyses : [titre, texte] pour chaque zone d'information non vide.
export const SECTIONS = [['Bâtiments par hauteur', 'bld-info'], ['Toits et solaire', 'ro-info'], ['Arbres', 'tr-info'], ['Montée des eaux', 'flood-info'], ['Heures de soleil', 'sun-day-info'], ['Ombres', 'sun-info'], ['Paysage', 'wd-info']];
export const collect = (get) => SECTIONS.map(([t, id]) => [t, (get(id) || '').trim()]).filter(([, v]) => v);
