// Mode kiosque : une adresse « ?kiosk=0942-6538 » ouvre cette dalle en 3D, sans réglages ni boutons, avec la caméra qui tourne.
// Pour un écran d'exposition. Échap rend l'interface.
import { $ } from './util.js';
import { state } from './state.js';

// Identifiant de dalle demandé par l'adresse (« 0942-6538 »), ou null
export const kioskTile = (search) => {
  const v = new URLSearchParams(search).get('kiosk');
  return v && /^\d{4}-\d{4}$/.test(v.trim()) ? v.trim() : null;
};

export function initKiosk() {
  const id = kioskTile(location.search);
  if (!id) return;
  document.body.classList.add('kiosk');
  const cap = document.createElement('div');
  cap.id = 'kiosk-caption'; cap.textContent = `LiDAR HD · ${id} · © IGN`;
  document.body.append(cap);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') document.body.classList.remove('kiosk'); });
  (async () => {
    const { openTileById } = await import('./map.js'); // chargé ici : la partie pure ci-dessus se teste sans la carte
    if (!(await openTileById(id))) { document.body.classList.remove('kiosk'); return; }
    const t0 = Date.now(); // attend que la vue 3D soit prête, puis lance l'orbite lente
    const wait = setInterval(() => {
      if (state.store && state.fitted) { clearInterval(wait); $('fl-mode').value = 'orbit'; $('fl-speed').value = '0'; $('fl-mode').dispatchEvent(new Event('change')); $('fl-go').click(); }
      else if (Date.now() - t0 > 120000) clearInterval(wait);
    }, 1000);
  })();
}
