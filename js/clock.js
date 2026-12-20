// Date et heure dans la barre du haut, dans la langue de l'interface (l'heure est celle de l'appareil)
import { getLang } from './i18n.js';

const LOCALES = { fr: 'fr-FR', en: 'en-GB', es: 'es-ES', de: 'de-DE', it: 'it-IT' };

// { date: 'sam. 20 déc.', time: '14:05', full: 'samedi 20 décembre 2026, 14:05:09' }
export const localeOf = (l) => LOCALES[l] || LOCALES.fr;
export function formatClock(d, lang = 'fr') {
  const loc = LOCALES[lang] || LOCALES.fr;
  return {
    date: d.toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short' }),
    time: d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' }),
    full: d.toLocaleDateString(loc, { dateStyle: 'full' }) + ', ' + d.toLocaleTimeString(loc, { timeStyle: 'medium' }),
  };
}

export function initClock() {
  const el = document.getElementById('clock');
  if (!el) return;
  const tick = () => {
    const c = formatClock(new Date(), getLang());
    el.innerHTML = `<span class="ck-date">${c.date}</span> <b class="ck-time">${c.time}</b>`;
    el.title = c.full;
  };
  tick();
  setInterval(tick, 5000);
  setTimeout(tick, 1200); // la langue enregistrée se charge après le premier affichage
  document.getElementById('lang')?.addEventListener('change', () => setTimeout(tick, 150)); // après le changement de langue (chargement asynchrone)
}
