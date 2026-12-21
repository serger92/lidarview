// Bouton « Réinitialiser la carte » : fond, couches et sélection de dalles reviennent à leur état d'origine, et la carte à la vue par défaut (France entière, nord en haut).
import { map } from './map.js';
import { motionMs } from './util.js';

const $ = (id) => document.getElementById(id);
export const DEFAULT_VIEW = { center: [2.35, 46.6], zoom: 5.5, bearing: 0, pitch: 0 };

export function resetMap() {
  // les contrôles de la carte « Couches » retrouvent la valeur écrite dans la page ; l'événement change fait le reste (visibilité, mémorisation)
  const fire = (el) => el.dispatchEvent(new Event('change', { bubbles: true }));
  for (const el of document.querySelectorAll('#maplayers input[type=checkbox]')) if (el.checked !== el.defaultChecked) { el.checked = el.defaultChecked; fire(el); }
  for (const el of document.querySelectorAll('#maplayers select')) {
    const d = [...el.options].findIndex((o) => o.defaultSelected), i = d < 0 ? 0 : d;
    if (el.selectedIndex !== i) { el.selectedIndex = i; fire(el); }
  }
  for (const el of document.querySelectorAll('#maplayers input[type=range]')) if (el.value !== el.defaultValue) { el.value = el.defaultValue; el.dispatchEvent(new Event('input', { bubbles: true })); fire(el); }
  if (!$('sel-clear').hidden) $('sel-clear').click(); // dalles sélectionnées
  map.stop();
  map.flyTo({ ...DEFAULT_VIEW, duration: motionMs(900), essential: true });
}

export function initMapReset() { $('btn-mapreset').onclick = resetMap; }
