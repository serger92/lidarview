// Pavé de boutons 3 × 3 (carte et vue 3D). Chaque case : [id, icône, titre, action] ou null.
// Les boutons répétables (zoom, flèches) se répètent tant qu'on reste appuyé.
const PATHS = {
  up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  top: 'M4 4h16v16H4zM4 4l16 16', north: 'M7 18V6l10 12V6',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1 1-1.1 1.8M12 17h.01',
  center: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v4M12 18v4M2 12h4M18 12h4',
};
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

export function makePad(cells, className = '') {
  const el = document.createElement('div');
  el.className = ('navpad ' + className).trim();
  for (const c of cells) {
    if (!c) { el.append(document.createElement('span')); continue; }
    const [id, icon, title, fn, repeat = true] = c;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'navbtn ' + id; b.title = title; b.setAttribute('aria-label', title);
    b.innerHTML = svg(PATHS[icon]);
    b.onclick = fn;
    if (repeat) {
      let t;
      b.onpointerdown = () => { clearInterval(t); t = setTimeout(() => { t = setInterval(fn, 260); }, 450); };
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => { clearTimeout(t); clearInterval(t); });
    }
    el.append(b);
  }
  return el;
}
