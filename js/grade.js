// Pente maximale d'un profil en long : plus forte pente moyenne sur une fenêtre glissante (10 m par défaut). Logique pure.
// line : [{ t (abscisse en m), z (altitude en m) }] trié par t ; renvoie { percent, at (abscisse du début de la fenêtre) } ou null
export function maxGrade(line, win = 10) {
  if (!line || line.length < 2) return null;
  let best = null, j = 0;
  for (let i = 0; i < line.length; i++) {
    while (j < line.length - 1 && line[j].t - line[i].t < win) j++;
    const dt = line[j].t - line[i].t;
    if (dt < win * 0.6) continue; // fenêtre trop courte (fin de ligne)
    const p = ((line[j].z - line[i].z) / dt) * 100;
    if (!best || Math.abs(p) > Math.abs(best.percent)) best = { percent: p, at: line[i].t };
  }
  return best;
}
