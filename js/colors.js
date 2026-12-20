// Rampes de couleurs (modes « altitude », « hauteur au-dessus du sol », « pente ») et légendes. Logique pure.
export const RAMPS = {
  height: { stops: [[0, [40, 60, 200]], [1 / 3, [30, 190, 170]], [2 / 3, [240, 230, 60]], [1, [220, 50, 40]]], unit: 'm', title: 'Altitude' },
  agl: { stops: [[0, [60, 70, 200]], [2, [30, 190, 170]], [8, [120, 210, 80]], [18, [240, 230, 60]], [35, [220, 50, 40]]], unit: 'm', title: 'Hauteur / sol' },
  slope: { stops: [[0, [40, 160, 70]], [10, [200, 220, 70]], [25, [250, 160, 40]], [40, [220, 50, 40]], [60, [120, 20, 120]]], unit: '°', title: 'Pente' },
};

// Rampes pour la vision des couleurs : bleu foncé → jaune (dérivées de viridis et cividis), lisibles en cas de daltonisme
export const RAMPS_SAFE = {
  height: { ...RAMPS.height, stops: [[0, [68, 1, 84]], [1 / 3, [49, 104, 142]], [2 / 3, [53, 183, 121]], [1, [253, 231, 37]]] },
  agl: { ...RAMPS.agl, stops: [[0, [68, 1, 84]], [2, [49, 104, 142]], [8, [38, 173, 129]], [18, [160, 218, 57]], [35, [253, 231, 37]]] },
  slope: { ...RAMPS.slope, stops: [[0, [0, 32, 77]], [10, [64, 90, 120]], [25, [124, 123, 120]], [40, [190, 175, 100]], [60, [255, 233, 69]]] },
};

// Écrit dans out[j..j+2] la couleur de la rampe pour la valeur v (bornée aux extrémités)
export function ramp(stops, v, out, j) {
  const n = stops.length;
  if (!(v > stops[0][0])) { const c = stops[0][1]; out[j] = c[0]; out[j + 1] = c[1]; out[j + 2] = c[2]; return; }
  for (let i = 1; i < n; i++) {
    if (v <= stops[i][0] || i === n - 1) {
      const [p0, c0] = stops[i - 1], [p1, c1] = stops[i];
      const u = Math.min(1, (v - p0) / (p1 - p0));
      out[j] = c0[0] + (c1[0] - c0[0]) * u; out[j + 1] = c0[1] + (c1[1] - c0[1]) * u; out[j + 2] = c0[2] + (c1[2] - c0[2]) * u;
      return;
    }
  }
}

// Dégradé CSS d'une rampe (positions normalisées sur [0, 1])
export function gradientCss(stops) {
  const a = stops[0][0], b = stops[stops.length - 1][0];
  return 'linear-gradient(90deg,' + stops.map(([p, c]) => `rgb(${c}) ${(((p - a) / (b - a)) * 100).toFixed(1)}%`).join(',') + ')';
}
