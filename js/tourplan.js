// Ordre de visite d'une visite virtuelle. Logique pure.
// Pure. pois : [{ x, y, kind, text, r }] ; renvoie l'ordre de visite par plus proche voisin depuis `start`, et les points d'arrêt (à r + 4 m avant le centre, côté d'où l'on vient).
export function planTour(pois, start) {
  const left = [...pois], route = []; let cur = { x: start.x, y: start.y };
  while (left.length) {
    let bi = 0, bd = Infinity;
    left.forEach((p, i) => { const d = Math.hypot(p.x - cur.x, p.y - cur.y); if (d < bd) { bd = d; bi = i; } });
    const p = left.splice(bi, 1)[0], d = Math.hypot(p.x - cur.x, p.y - cur.y) || 1, back = Math.min(d, (p.r || 0) + 4);
    route.push({ ...p, stop: { x: p.x - ((p.x - cur.x) / d) * back, y: p.y - ((p.y - cur.y) / d) * back } });
    cur = route[route.length - 1].stop;
  }
  return route;
}

