// Index de la recherche d'outil : chaque section du panneau et chacun de ses réglages, lus dans la page (donc toujours à jour et dans la langue affichée),
// avec des mots proches en français et en anglais pour trouver un outil sans connaître son nom.
export const SYNONYMS = {
  display: 'couleur points taille affichage rendu relief budget orthophoto altitude color size rendering',
  adv3d: 'lumière éclairage fond contraste luminosité flou qualité vitesse light background brightness quality',
  osm: 'route chemin voie ferrée train rivière sentier bâtiments road railway river path buildings',
  measure: 'distance longueur surface aire volume pente profil visibilité hauteur règle length area slope height ruler viewshed',
  analyses: 'maison immeuble hauteur étages inondation crue montée des eaux house building flood storeys water level',
  reliefwater: 'courbes de niveau ruissellement écoulement bassin versant talus eau contour lines runoff catchment',
  terrainx: 'archéologie ligne électrique pylône falaise humidité micro-relief archaeology power line cliff moisture',
  landscape: 'vent parcelle cadastre canopée forêt wind parcel cadastre canopy forest',
  'stats-card': 'nombre de points densité statistiques count density',
  'tiles-card': 'dalles voisines quartier tiles',
  terrain: 'pente inclinaison ombrage sol slope steepness hillshade ground',
  sun: 'soleil ombre lumière heure ensoleillement lever coucher shadow sunlight time sunrise sunset',
  altitude: 'hauteur tranche filtre élévation height slice elevation filter',
  scenes3d: 'enregistrer sauvegarder favoris vue save bookmark view',
  tour: 'étapes caméra présentation animation steps camera',
  flight: 'drone survol avion film fly plane flyover',
  walk: 'piéton marcher promenade pedestrian street walking',
  lasso: 'sélection masquer isoler effacer select hide isolate',
  trail: 'randonnée dénivelé sentier marche temps hiking elevation gain trail',
  earthwork: 'terrassement plateforme creuser terre excavation digging earthwork',
  trees: 'arbre forêt végétation cime hauteur tree forest vegetation crown',
  opendata: 'prix vente immobilier dvf urbanisme plu risque radon dpe élections école transport price sale real estate planning risk school',
  pools: 'piscine baignade pool swimming',
  roofs: 'toiture panneau solaire photovoltaïque roof solar panel',
  toponyms: 'nom village hameau étiquette name village label',
  massing: 'projet construction extension maison gabarit project building extension',
  peaks: 'montagne sommet col volcan panorama mountain summit pass',
  weather: 'pluie neige température vent météo rain snow temperature wind forecast',
  cut: 'coupe section plan trancher cross-section slice',
  classes: 'classification sol végétation bâtiment eau pont filtre ground vegetation building water bridge',
};

const clean = (s) => (s || '').replace(/[\s\u00a0]+/g, ' ').replace(/\s*:\s*$/, '').trim();
// Texte propre d'un libellé : sans les valeurs, listes et aides qu'il contient
function ownText(el) {
  const c = el.cloneNode(true);
  c.querySelectorAll('select, input, output, small, button, svg, em, textarea, .sec-help').forEach((x) => x.remove());
  return clean(c.textContent);
}
export const sectionTitle = (d) => { const s = d.querySelector(':scope > summary'); return s ? ownText(s) : ''; };

// Réglages d'une section : [{ label, keys, el }] ; les lignes de résultats et les listes générées sont laissées de côté
export function sectionControls(d) {
  const out = [], seen = new Set();
  for (const el of d.querySelectorAll('label, button')) {
    if (el.closest('summary, table, ul, ol, .od-filters, .od-rows') || (el.tagName === 'BUTTON' && el.closest('label')) || el.hidden) continue;
    const label = ownText(el.tagName === 'BUTTON' ? Object.assign(document.createElement('span'), { innerHTML: el.innerHTML }) : el);
    if ((label.match(/\p{L}/gu) || []).length < 3 || label.length > 70 || seen.has(label)) continue;
    seen.add(label);
    const opts = [...el.querySelectorAll('option')].map((o) => o.textContent).join(' ');
    out.push({ label, keys: clean(`${el.title || ''} ${opts}`), el });
  }
  return out;
}
