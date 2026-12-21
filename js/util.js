// Utilitaires partagés : DOM, classes LiDAR, téléchargement, coordonnées affichées.
export const $ = (id) => document.getElementById(id);
export const status = (t) => ($('status').textContent = t);

// Classes ASPRS / IGN
export const CLASSES = {
  1: ['Non classé', [170, 170, 170]],
  2: ['Sol', [176, 128, 74]],
  3: ['Végétation basse', [150, 220, 120]],
  4: ['Végétation moyenne', [80, 190, 80]],
  5: ['Végétation haute', [20, 120, 50]],
  6: ['Bâtiment', [230, 70, 60]],
  9: ['Eau', [60, 130, 240]],
  17: ['Pont', [240, 200, 60]],
  64: ['Sursol pérenne', [200, 100, 220]],
  65: ['Artefacts', [255, 140, 0]],
  66: ['Points virtuels', [90, 90, 90]],
  67: ['Divers', [120, 120, 160]],
};
// Palette « sûre » pour la vision des couleurs (d'après Okabe-Ito) : les classes restent distinguables en cas de daltonisme
const SAFE = {
  2: [166, 118, 29], 3: [240, 228, 66], 4: [0, 158, 115], 5: [0, 70, 90], 6: [213, 94, 0], 9: [0, 114, 178],
  17: [204, 121, 167], 64: [86, 180, 233], 65: [235, 235, 235],
};
let safePalette = false;
// Durée d'animation : nulle quand « Réduire les animations » est active (réglage ou préférence du système)
export const motionMs = (ms) => (document.documentElement.classList.contains('a11y-calm') ? 0 : ms);
export const setSafePalette = (on) => { safePalette = !!on; };
export const isSafePalette = () => safePalette;
export const classInfo = (c) => {
  const k = CLASSES[c];
  if (!k) return [`Classe ${c}`, [200, 200, 200]];
  return safePalette && SAFE[c] ? [k[0], SAFE[c]] : k;
};

export const fmtLL = (lat, lon) =>
  `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? 'E' : 'O'}`;

export const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

export function download(name, parts, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(parts, { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export const unionBox = (bs) => [
  Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])),
  Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3])),
];

// Pastille de coordonnées (carte et 3D) ; un clic copie « lat, lon »
let coordsCopy = '';
export function showCoords(text, copy) {
  $('coords').hidden = false;
  $('coords-text').textContent = text;
  coordsCopy = copy;
}
export function initCoords() {
  $('coords').onclick = async () => {
    try { await navigator.clipboard.writeText(coordsCopy); } catch { return; }
    const t = $('coords-text'), old = t.textContent;
    t.textContent = 'Copié ✓';
    setTimeout(() => (t.textContent = old), 900);
  };
}

// Échappe un texte venu d'une source externe avant de l'insérer dans du HTML
export const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
