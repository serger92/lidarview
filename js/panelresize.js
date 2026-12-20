// Redimensionnement du panneau de gauche à la souris (poignée sur son bord droit), taille mémorisée.
const KEY = 'panel-w', MIN = 200;
const root = document.documentElement;
const maxW = () => Math.max(MIN, Math.min(640, Math.round(innerWidth * 0.6)));
export const clampPanelWidth = (w, max = maxW()) => Math.round(Math.min(max, Math.max(MIN, w)));

function apply(w) { root.style.setProperty('--panel-w', w + 'px'); }

export function initPanelResize() {
  const grip = document.getElementById('panel-grip'), panel = document.getElementById('panel');
  if (!grip || !panel) return;
  let saved = null;
  try { saved = +localStorage.getItem(KEY) || null; } catch { /* stockage indisponible */ }
  if (saved) apply(clampPanelWidth(saved));
  const width = () => panel.getBoundingClientRect().width;
  grip.onpointerdown = (e) => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId); grip.classList.add('drag'); document.body.classList.add('resizing');
    const x0 = e.clientX, w0 = width();
    grip.onpointermove = (m) => apply(clampPanelWidth(w0 + m.clientX - x0));
    grip.onpointerup = grip.onpointercancel = () => {
      grip.onpointermove = grip.onpointerup = grip.onpointercancel = null; grip.classList.remove('drag'); document.body.classList.remove('resizing');
      try { localStorage.setItem(KEY, String(Math.round(width()))); } catch { /* ignore */ }
    };
  };
  grip.ondblclick = () => { root.style.removeProperty('--panel-w'); try { localStorage.removeItem(KEY); } catch { /* ignore */ } };
  addEventListener('resize', () => { if (root.style.getPropertyValue('--panel-w')) apply(clampPanelWidth(width())); });
}
