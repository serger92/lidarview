// Aide d'accueil : trois étapes pour démarrer ; masquable pour de bon, rouvrable avec le bouton « ? ».
import { $ } from './util.js';

const KEY = 'welcome-off';
export const welcomeDisabled = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

export function showWelcome(on) { $('welcome').hidden = !on; }

export function initWelcome() {
  $('welcome-close').onclick = () => {
    if ($('welcome-never').checked) { try { localStorage.setItem(KEY, '1'); } catch { /* ignore */ } }
    showWelcome(false);
  };
  $('btn-help').onclick = () => showWelcome($('welcome').hidden);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('welcome').hidden && !e.target.matches?.('input, select, textarea')) showWelcome(false); });
  if (!welcomeDisabled()) showWelcome(true);
}
