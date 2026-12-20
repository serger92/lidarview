// Un seul outil de tracé au clic à la fois dans la vue 3D (mesures, chemin, vol, volume de projet, déblai / remblai) :
// celui qui démarre arrête le précédent, pour qu'un clic ou une touche ne serve jamais à deux outils.
let owner = null, stop = null;
// À appeler au début d'un tracé ; stopFn arrête proprement cet outil quand un autre prend la main.
export function takeDraw(name, stopFn) {
  if (owner && owner !== name && stop) { const f = stop; owner = null; stop = null; try { f(); } catch { /* l'outil précédent est déjà arrêté */ } }
  owner = name; stop = stopFn;
}
// À appeler quand le tracé se termine ou est annulé (sans effet si un autre outil a déjà pris la main).
export function dropDraw(name) { if (owner === name) { owner = null; stop = null; } }
export const drawOwner = () => owner;
