// Modèle numérique de surface (DSM) et ombres portées du soleil sur la grille du sol. Logique pure.
import { groundZ } from './ground.js';

// DSM : altitude maximale par cellule, sur la même grille que le sol (g : { cell, N, W, z, fallback }). Les cellules vides prennent l'altitude du sol.
export function buildDsm(s, g) {
  const { cell, N, W } = g, z = new Float32Array(W * W).fill(-Infinity);
  for (let i = 0; i < s.n; i++) {
    const cx = Math.floor(s.pos[3 * i] / cell) + N, cy = Math.floor(s.pos[3 * i + 1] / cell) + N;
    if (cx < 0 || cy < 0 || cx >= W || cy >= W) continue;
    const k = cy * W + cx, v = s.pos[3 * i + 2];
    if (v > z[k]) z[k] = v;
  }
  for (let k = 0; k < z.length; k++) if (z[k] === -Infinity) z[k] = Number.isNaN(g.z[k]) ? g.fallback : g.z[k];
  return { cell, N, W, z, fallback: g.fallback };
}

// Ombre du sommet de chaque cellule : 1 si un relief du DSM masque le soleil (azimut depuis le nord, élévation en degrés)
export function shadeGrid(dsm, azimuth, elevation, maxDist = 1500) {
  const { cell, N, W, z } = dsm, out = new Uint8Array(W * W);
  if (elevation <= 0.5) return out.fill(1); // nuit ou soleil rasant : tout est à l'ombre
  const az = (azimuth * Math.PI) / 180, dx = Math.sin(az), dy = Math.cos(az), tan = Math.tan((elevation * Math.PI) / 180);
  let zmax = -Infinity;
  for (let k = 0; k < z.length; k++) if (z[k] > zmax) zmax = z[k];
  const steps = Math.floor(maxDist / cell);
  for (let cy = 0; cy < W; cy++) for (let cx = 0; cx < W; cx++) {
    const k = cy * W + cx, z0 = z[k], reach = Math.min(steps, Math.ceil((zmax - z0) / tan / cell)); // au-delà, plus rien n'est assez haut
    for (let t = 1; t <= reach; t++) {
      const ix = Math.round(cx + dx * t), iy = Math.round(cy + dy * t);
      if (ix < 0 || iy < 0 || ix >= W || iy >= W) break;
      if (z[iy * W + ix] > z0 + tan * t * cell + 0.3) { out[k] = 1; break; }
    }
  }
  return out;
}

// Un point est à l'ombre si le sommet de sa cellule l'est, ou s'il est sous la surface (sous un arbre ou un toit)
export function pointShaded(sh, x, y, z, under = 1.5) {
  const { dsm, shade } = sh, cx = Math.floor(x / dsm.cell) + dsm.N, cy = Math.floor(y / dsm.cell) + dsm.N;
  if (cx < 0 || cy < 0 || cx >= dsm.W || cy >= dsm.W) return false;
  const k = cy * dsm.W + cx;
  return shade[k] === 1 || dsm.z[k] - z > under;
}
export { groundZ };

// Heures d'ensoleillement par cellule : somme, sur la liste de positions du soleil [{ azimuth, elevation, hours }], de la durée représentée quand la cellule n'est pas à l'ombre.
export function sunHours(dsm, suns) {
  const out = new Float32Array(dsm.W * dsm.W);
  for (const s of suns) { if (s.elevation <= 0.5) continue; const sh = shadeGrid(dsm, s.azimuth, s.elevation); for (let k = 0; k < out.length; k++) if (!sh[k]) out[k] += s.hours; }
  return out;
}

// Comme sunHours, mais sans l'ombre qu'un toit se fait à lui-même : owner (Int32Array W×W, 0 = aucun toit) numérote les cellules de chaque toit,
// et une cellule ne peut pas être masquée par une cellule de même numéro (la perte d'orientation du pan est déjà comptée ailleurs).
export function sunHoursOwn(dsm, suns, owner, maxDist = 1500) {
  const { cell, W, z } = dsm, out = new Float32Array(W * W), steps = Math.floor(maxDist / cell);
  let zmax = -Infinity;
  for (let k = 0; k < z.length; k++) if (z[k] > zmax) zmax = z[k];
  for (const s of suns) {
    if (s.elevation <= 0.5) continue;
    const az = (s.azimuth * Math.PI) / 180, dx = Math.sin(az), dy = Math.cos(az), tan = Math.tan((s.elevation * Math.PI) / 180);
    for (let cy = 0; cy < W; cy++) for (let cx = 0; cx < W; cx++) {
      const k = cy * W + cx, z0 = z[k], me = owner ? owner[k] : 0, reach = Math.min(steps, Math.ceil((zmax - z0) / tan / cell));
      let lit = true;
      for (let t = 1; t <= reach; t++) {
        const ix = Math.round(cx + dx * t), iy = Math.round(cy + dy * t);
        if (ix < 0 || iy < 0 || ix >= W || iy >= W) break;
        const q = iy * W + ix;
        if (me && owner[q] === me) continue; // même toit : faîtage ou pan opposé
        if (z[q] > z0 + tan * t * cell + 0.3) { lit = false; break; }
      }
      if (lit) out[k] += s.hours;
    }
  }
  return out;
}
