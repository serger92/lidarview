// Documentation en ligne : fenêtre avec sommaire et recherche. Français ou anglais (les autres langues de l'interface retombent sur l'anglais).
import { $ } from './util.js';
import { getLang } from './i18n.js';
import { DOCS, parseMd, filterDocs } from './helpdocs.js';

const docLang = () => (getLang() === 'fr' ? 'fr' : 'en');
const segs = (parent, list) => { for (const g of list) { if (g.b) { const b = document.createElement('b'); b.textContent = g.s; parent.append(b); } else parent.append(g.s); } };

function render() {
  const sections = filterDocs(DOCS[docLang()], $('doc-q').value), toc = $('doc-toc'), body = $('doc-body');
  toc.replaceChildren(); body.replaceChildren();
  if (!sections.length) { const p = document.createElement('p'); p.textContent = docLang() === 'fr' ? 'Aucun résultat.' : 'No result.'; body.append(p); return; }
  for (const s of sections) {
    const a = document.createElement('a'); a.href = '#doc-' + s.id; a.textContent = s.title;
    a.onclick = (e) => { e.preventDefault(); document.getElementById('doc-' + s.id)?.scrollIntoView({ block: 'start' }); };
    toc.append(a);
    const sec = document.createElement('section'); sec.id = 'doc-' + s.id;
    const h = document.createElement('h3'); h.textContent = s.title; sec.append(h);
    for (const blk of parseMd(s.md)) {
      if (blk.t === 'p') { const p = document.createElement('p'); segs(p, blk.text); sec.append(p); }
      else { const ul = document.createElement('ul'); for (const it of blk.items) { const li = document.createElement('li'); segs(li, it); ul.append(li); } sec.append(ul); }
    }
    body.append(sec);
  }
}

export function showDoc(on, id) {
  $('doc').hidden = !on;
  if (on) { $('doc-q').value = ''; render(); if (id) document.getElementById('doc-' + id)?.scrollIntoView({ block: 'start' }); else $('doc-q').focus(); }
}

// Aide contextuelle : section du panneau (id du <details>) → chapitre de la documentation
export const HELP = { maplayers: 'map', places: 'save', adv3d: 'view3d', osm: 'view3d', measure: 'measure', analyses: 'buildings', reliefwater: 'relief', terrainx: 'relief', landscape: 'buildings', 'stats-card': 'measure', terrain: 'relief', sun: 'sun', altitude: 'view3d', scenes3d: 'save', tour: 'save', flight: 'export', walk: 'view3d', lasso: 'measure', trail: 'measure', trees: 'buildings', opendata: 'opendata', roofs: 'buildings', massing: 'buildings', earthwork: 'measure', toponyms: 'view3d', pools: 'buildings', peaks: 'relief' };
function sectionHelp() {
  for (const [sec, id] of Object.entries(HELP)) {
    const sum = document.querySelector(`details#${sec} > summary`); if (!sum) continue;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'sec-help'; b.textContent = '?'; b.title = 'Aide sur cette section'; b.setAttribute('aria-label', 'Aide sur cette section');
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); showDoc(true, id); }; // sans replier la section
    sum.append(b);
  }
}

export function initDoc() {
  $('btn-doc').onclick = () => showDoc($('doc').hidden);
  sectionHelp();
  $('doc-close').onclick = () => showDoc(false);
  $('doc-q').oninput = render;
  document.addEventListener('langchange', () => { if (!$('doc').hidden) render(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('doc').hidden) { showDoc(false); e.stopPropagation(); } }, true);
}
