// Menu « À propos » : informations sur l'application et son auteur (source unique de la version).
import { $ } from './util.js';

export const APP = {
  name: 'LiDAR HD Viewer',
  author: 'Serge Retkowsky',
  email: 'serger92@icloud.com',
  version: 'V1.0',
  date: '19/12/2026',
};

export function initAbout() {
  $('about-author').textContent = APP.author;
  const mail = $('about-email');
  mail.textContent = APP.email; mail.href = 'mailto:' + APP.email;
  $('about-version').textContent = APP.version;
  $('about-date').textContent = APP.date;
  const dlg = $('about');
  $('btn-about').onclick = () => dlg.showModal();
  $('about-close').onclick = () => dlg.close();
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // clic sur le fond
}
