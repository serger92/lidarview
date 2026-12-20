// Fiche « adresse » : ce qui entoure un point (surfaces qui le contiennent, éléments ponctuels proches). Logique pure.
import { pointInRing } from './geom.js';
import { distM } from './opendatacore.js';

// items : éléments d'une couche de données ouvertes ({ lon, lat } ou { rings }) ; renvoie { inside: [item], near: [{ it, d }] }
export function around(items, lon, lat, radius = 150, max = 3) {
  const inside = [], near = [];
  for (const it of items || []) {
    if (it.rings) { if (it.rings[0]?.length > 2 && pointInRing(lon, lat, it.rings[0])) inside.push(it); continue; }
    const d = distM(lon, lat, it.lon, it.lat);
    if (d <= radius) near.push({ it, d });
  }
  near.sort((a, b) => a.d - b.d);
  return { inside, near: near.slice(0, max) };
}
