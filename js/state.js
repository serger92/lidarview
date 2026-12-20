// État partagé et points d'accroche entre modules (évite les imports circulaires).
export const state = {
  store: null, // nuage fusionné : { n, pos, cls, rgb, inten, maxInten, zMin, zMax, hasRgb, origin, radius }
  session: null, // session de chargement en cours (voir loader.js)
  deck: null,
  photos: new Map(), // photos aériennes IGN de l'emprise, par période : { data, w, h, bbox, coverage }
  fitted: false, // la caméra a été cadrée sur la dalle
  ground: null, // grille d'altitude du sol (voir ground.js)
  tileBox: null, // emprise Lambert-93 de l'ensemble des dalles
  tileBoxes: [], // une emprise par dalle
  hidden: new Set(), // classes masquées
  shown: null, // points actuellement dessinés : { pos, idx, m }
  loadToken: 0,
  pointMeters: 0, // > 0 : taille des points en mètres (marche à hauteur d'homme) au lieu de pixels
  lasso: null, // sélection au lasso : { mode: 'pending' | 'hide' | 'isolate', inside(x, y, z), id }
};

// Les modules s'enregistrent ici ; main.js branche les implémentations.
export const hooks = {
  render() {}, // reconstruit les points puis les calques
  refresh() {}, // met à jour les calques seulement (léger)
  fit() {}, // cadre la caméra
  showViewer() {},
  onSettle() {}, // la vue 3D est complète : (first) => void
  tilesChanged() {},
  viewListeners: [], // fonctions appelées quand la caméra 3D bouge (mini-carte)
  viewChanged() { for (const f of hooks.viewListeners) f(); },
  mirrorView() {}, // recopie une vue sur la seconde caméra (vue comparée)
  refreshCompare() {}, // redessine la moitié droite de la vue comparée
  classesChanged() {}, // reconstruit la liste des classes après un changement de filtre
  sigParts: [], // fonctions () => valeur : éléments de la signature qui force une reconstruction complète des points (ombres, orthophoto…)
  layerProviders: [], // fonctions () => [layers deck.gl] ajoutées au-dessus du nuage
};
