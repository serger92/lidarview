# LidarView

Visualiseur web des nuages de points **LiDAR HD** de l'IGN (données ouvertes françaises). On choisit une zone sur une carte,
les dalles sont chargées en streaming et affichées en 3D, avec filtres, coupe et mesures.

Application statique : modules ES, aucune étape de build, aucune dépendance à installer.

## Lancer

```bash
python3 serve.py 8766
```

Puis ouvrir <http://localhost:8766>.

- Il faut servir le dossier en HTTP (les modules ES et les workers ne fonctionnent pas depuis `file://`).
- `serve.py` désactive le cache du navigateur : les modifications sont prises en compte à chaque rechargement.
- Une connexion internet est nécessaire (bibliothèques via CDN, fonds de carte et données IGN).
- Navigateur récent avec WebGL2 (Chrome, Edge, Firefox, Safari).

## Utiliser

1. **Trouver une zone** : bouton **Google Maps** (clique ensuite un point de la carte ou du nuage 3D pour l'ouvrir dans Google Maps, nouvel onglet) ; boussole (sur la carte et sur la vue 3D : une aiguille indique seulement le nord et tourne avec le cap, un clic remet le nord en haut ; sur la carte, clic droit glissé ou Ctrl + glisser pour tourner), barre de recherche (communes, adresses, lieux), bouton « Ma position », ou navigation sur la carte
   (glisser, molette, pavé en bas à droite). La grille des dalles apparaît à partir du zoom 13 ; la couche « Couverture LiDAR HD »
   montre où les données sont publiées. Le survol d'une dalle affiche sa date d'acquisition, son capteur et sa densité.
2. **Charger** : un clic sur une dalle la charge. Pour plusieurs dalles, cocher « Sélection multiple de dalles » (ou Maj + clic),
   puis « Charger N dalles ».
3. **Explorer en 3D** (**mode nuit** ; bouton **Avant / après (rideau)** : photo actuelle contre photo 1950-1965 ; **filtre de luminosité** de la photo pour isoler l'ombre ou les surfaces claires ; la carte 2D propose aussi les photos aériennes anciennes comme fond ; **profil en long** : « Garder pour comparer » conserve un profil en orange pour le comparer au suivant, avec la pente moyenne de chacun ; aide d'accueil rouvrable avec « ? ») (couleur « Orthophoto » : choix de la **période de photos aériennes IGN**, actuelle ou 1950-1965, 1965-1980, 1980-1995, 2000-2005, 2006-2010, 2011-2015, 2016-2020 ; en vue comparée, une autre époque à droite pour voir l'évolution sur le même relief ; là où une époque n'a pas de photo, les points gardent leur couleur de classe) (boutons en haut : **capture PNG** de la vue avec échelle, nord et légende ; **mode présentation** en plein écran sans panneaux, Échap pour quitter) (le panneau de gauche se redimensionne en glissant son bord droit ; double-clic : taille d'origine) : couleur par classification, altitude, **hauteur au-dessus du sol**, **pente du terrain**, RVB, **orthophoto IGN** ou intensité (légende pour les modes continus) ;
   Eye-Dome Lighting et **brume de profondeur** ; **vue comparée** (écran partagé nuage | orthophoto, caméras synchronisées, séparation déplaçable à la souris (double-clic : au milieu) ; la moitié droite peut aussi afficher une **carte satellite** IGN calée sur la caméra 3D, qu'on peut déplacer et tourner) ; ciel selon le thème ; taille des points ; budget de points et niveau de détail ; filtre par classe (clic sur la pastille = isoler une classe, « Terrain nu » =
   sol et eau seulement) ; **courbes de niveau** (5 à 50 m) ; **filtre d'altitude** ; coupe (tranche) ; tracés et bâtiments BD TOPO ou OpenStreetMap.
   **Interagir** : survol d'un point = infobulle (classe, altitude, hauteur au-dessus du sol) ; double-clic = recentrer la caméra sur ce point et tourner autour de lui ;
   clic sur un bâtiment = le surligner (hauteur LiDAR et BD TOPO, altitude du toit, emprise BD TOPO) ; mini-carte orthophoto en bas à droite (zone vue par la caméra, clic = recentrer ; bouton en haut à droite pour l'agrandir, Échap pour réduire, déplacement et zoom possibles une fois agrandie).
   **Mesurer et analyser** : point (attributs), distance, surface, profil en long, **volume** (déblai / remblai par rapport à une altitude de référence, volume du bâti et de la végétation),
   **visibilité** (surfaces visibles depuis un point, hauteur d'œil et rayon réglables) ; **soleil et ombres** (date, heure légale, animation de la journée) ;
   **coupe en direct** (plan de la tranche dessiné dans la scène, balayage automatique aller-retour) ; **vol automatique** (orbite continue ou survol d'un parcours tracé sur le nuage, caméra qui suit le sol) ; **échelle graphique** en 3D ; les ombres du soleil s'appliquent aussi à la moitié droite de la vue comparée, qui propose 16 fonds au choix (satellite, photos aériennes 1950-1995, cadastre, ombrage du relief, pente, forêt, Corine Land Cover, géologie, risques, état-major, Cassini, Plan IGN, OSM, OpenTopoMap) ou le nuage recoloré (classification, altitude, hauteur, pente, RVB, intensité) ;
   **interface FR / EN** (menu en haut à droite, choix mémorisé) et **fenêtre d'attente** pendant le chargement des dalles (masquable pour de bon) ; **relief fin et eau** (relief local LRM pour voir talus, murets et anciens chemins sous les arbres, réseau de ruissellement, cuvettes avec volume stockable) et **statistiques de la scène** ; **écoulement de l'eau** (outil « Écoulement » : chemin vers l'aval et bassin versant amont d'un point) ; **rideau** en vue comparée (les deux versions superposées, séparées par une barre déplaçable) ;
   **analyses de zone** : pente moyenne, orientation dominante et dénivelé d'un polygone, couverture de canopée, hauteur moyenne et arbre le plus haut, **ligne de vue** entre deux points (obstacle localisé) ;
   **bâtiments par hauteur** (tous les bâtiments colorés selon leur hauteur, étiquettes et filtre min/max) et **montée des eaux** (niveau réglable, propagation depuis les plans d'eau, surface inondée).
5. **Naviguer en 3D** : pavé de vue et pavé de déplacement, ou le clavier (`?` affiche l'aide) :
   flèches = déplacer, Maj + flèches = pivoter / incliner, `+` / `-` = zoom, `T` dessus, `H` ensemble, `N` nord, `C` recentrer.
6. **Mémoire** : l'étoile enregistre un **lieu** (vue de la carte) ; le panneau « Scènes » enregistre une **scène 3D** (dalles, caméra, réglages, filtres, visite) qu'on
   rouvre en un clic depuis la carte ou la vue 3D ; les réglages d'affichage sont conservés entre deux sessions (bouton « Réglages par défaut » pour les effacer).
   Tout reste dans le navigateur (`localStorage`). **Visite guidée** : on enregistre des positions de caméra puis « Lecture » les enchaîne.
7. **Export PNG de la carte** : bouton appareil photo dans la barre du haut.

## Structure

```
index.html        page, panneaux, icônes
main.js           point d'entrée : branche les modules
worker.js         téléchargement + décompression COPC (HTTP Range), cache IndexedDB de la hiérarchie
serve.py          serveur de développement sans cache
favicon.svg       icône
style.css         thèmes clair / sombre et composants
js/
  state.js        état partagé et points d'accroche (évite les imports circulaires)
  util.js         DOM, classes LiDAR, coordonnées affichées
  geo.js          Lambert-93 ⇄ WGS84, emprise d'une dalle
  map.js          carte MapLibre, fonds, couches IGN, grille et sélection des dalles, infos au survol
  search.js       recherche de lieu (géocodeur IGN) et géolocalisation
  places.js       lieux enregistrés (localStorage)
  mapshot.js      export PNG de la carte
  loader.js       pool de workers, session de chargement, états des dalles
  planner.js      choix des nœuds à charger / décharger (logique pure, testée)
  render.js       nuage de points deck.gl, caméra, taille automatique
  edl.js          Eye-Dome Lighting (rendu dans un tampon avec profondeur, passe d'écran)
  cut.js          coupe (tranche) et masque des points visibles
  ground.js       grille d'altitude du sol (pose des tracés et bâtiments)
  vectors.js      tracés et bâtiments IGN BD TOPO / OSM
  measure.js      mesures : point, distance, surface, profil
  pad.js          pavé de boutons réutilisable
  navpad3d.js     pavés et raccourcis clavier de la vue 3D
  interact3d.js   infobulle au survol, double-clic pour recentrer, clic sur un bâtiment
  building.js     sélection d'un bâtiment par connexité, hauteur robuste (pur)
  terrain.js      courbes de niveau (marching squares) et « Terrain nu »
  colors.js       rampes de couleurs et légendes (pur)
  tour.js         visite guidée
  minimap.js      mini-carte orthophoto synchronisée avec la caméra 3D
  merge.js        fusion incrémentale des blocs de points (pur)
  pointbuild.js   construction incrémentale des tampons de points affichés (pur)
  sun.js, shadow.js, shadows.js   position du soleil, ombres portées sur le DSM, panneau
  analysis.js     volumes de terrain et visibilité (pur)
  scalebar.js     échelle graphique de la vue 3D
  cutplane.js     plan de la tranche et balayage
  flight.js       vol automatique : orbite et parcours
  i18n.js         langue de l'interface (FR / EN) : dictionnaire, fragments de messages, traduction du DOM
  loadingpopup.js fenêtre d'attente pendant le chargement d'un nuage
  relief.js       relief local (LRM) : grille fine du sol et retrait de la forme générale
  stats.js        statistiques de la scène (classes, altitudes, emprise, densité)
  terrainviz.js   cartes superposées : relief local, réseau de ruissellement, cuvettes ; panneau de statistiques
  hydro.js        écoulement de l'eau : comblement des cuvettes, chemin aval, bassin versant
  basemaps.js     fonds de carte et modes de couleur de la moitié droite de la vue comparée
  zones.js        pente/orientation, végétation, ligne de vue, montée des eaux (pur)
  analyses.js     bâtiments par hauteur et montée des eaux (calques et panneau)
  ortho.js        orthophoto IGN utilisée comme couleur des points
  compare.js      vue comparée : seconde instance deck.gl ou carte satellite, caméras synchronisées
  geom.js         géométrie 2D pure (point dans un polygone, aire)
  panelresize.js  redimensionnement du panneau de gauche à la souris (largeur mémorisée)
  viewshot.js     capture PNG de la vue 3D (échelle, nord et légende incrustés)
  present.js      mode présentation (plein écran, panneaux masqués)
  compasstoggle.js bouton pour masquer / afficher la boussole (mémorisé)
  (outils)        le dock flottant en bas de l'écran regroupe les boutons d'action (lieux, Google Maps, captures, présentation, boussole, aide, fiche)
  rail.js         rail d'icônes à gauche de la vue 3D : une icône par section, qui ouvre un tiroir (re-cliquer referme)
  shortcuts.js    raccourcis clavier : 1…0 pour les sections du rail, S P I G B pour le dock, K pour la liste
  tooltip.js      infobulles du rail et du dock (libellé court + raccourci)
  clock.js        date et heure dans la barre du haut (dans la langue choisie)
  walk.js         marche à 1,70 m du sol et vol libre (ZQSD / WASD, souris, molette), suite du parcours tracé
  lasso.js        sélection au lasso : masquer, isoler, statistiques
  hist.js         histogramme d'altitudes interactif (glisser pour filtrer)
  peaks.js        sommets et cols (OpenStreetMap), étiquettes 3D, table d'orientation, panorama à 360°
  weather.js      météo et neige du lieu (Open-Meteo, au clic)
  trail.js        profil en long d'un chemin : dénivelés, pente max, temps de marche (Tobler)
  trees.js        inventaire des arbres : détection des cimes, hauteur, houppier
  terrainx.js     détections du terrain (calcul) : ombrage multidirectionnel, ouverture du ciel, anomalies, lignes électriques, parois, humidité
  terrainxui.js   détections du terrain (interface et calques)
  outliers.js     points aberrants : bornes d'altitude plausibles (centiles élargis), échelles et vue recalées
  cinema.js       film cinématique : plan-séquence (spline Catmull-Rom), mode présentation, enregistrement WebM facultatif
  opendata.js     Données ouvertes : DVF, PLU, Géorisques, patrimoine, Natura 2000/ZNIEFF, Hub'Eau, DPE, population/SIRENE, CORINE, climat et air, transports, équipements, énergie, sols pollués, servitudes, archéologie, élections (présidentielle 2022, législatives 2024) (opendatacore.js : analyse des réponses)
  dvfcard.js      Fenêtre de détail d'une vente DVF (surfaces, pièces, parcelles, écart à la médiane, bâtiment LiDAR, surface cadastrale, liens source) et fiches DPE, risques, patrimoine
  uimode.js       Mode simple / expert du rail : sections essentielles, mode au premier lancement
  toolindex.js    Index de la recherche d'outil : sections, réglages lus dans la page, mots proches FR/EN
  offlinecore.js  Préchargement des fonds de carte : tuiles d'une vue, URL, limite (240) et serveurs préchargeables (Géoplateforme seulement)
  offline.js      Tuiles déjà en cache pour la vue, préchargement de la zone visible, pastille « Connexion lente »
  perfcore.js     Classe d'appareil, budget de départ et plafond, paliers, gouverneur d'images par seconde (logique pure)
  perf.js         Mesure des images par seconde pendant les gestes et réduction automatique du budget de points (jamais de hausse)
  address.js      Fiche adresse : clic sur la scène → bâtiment, relief, urbanisme, risques, ventes proches (addresscore.js : logique pure)
  buildable.js    Terrain constructible indicatif : note pente, bâti, zonage, servitudes, risques (buildui.js : affichage)
  grade.js        Pente maximale d'un profil en long
  zonecore.js     Comparaison de deux zones (zonecompare.js : instantané de référence)
  palette.js      palette de commandes Ctrl/Cmd + K (fuzzy.js : recherche approchée)
  share.js        lien de partage (?scene=…, sharecode.js : encodage)
  vtour.js        visite virtuelle à hauteur d'homme (tourplan.js : ordre de visite)
  report.js       rapport imprimable A4 (reportdata.js : sections)
  presets.js      préréglages de rendu (Relief, Végétation, Archéologie, Nuit, Maquette) ; mode de couleur « Maquette »
  splash.js       écran de démarrage animé (balayage de points sur un relief)
  scan.js, scanext.js, scanui.js  balayage LiDAR : le nuage se révèle depuis le centre avec un front lumineux (bouton ou touche L, automatique à l'ouverture d'une dalle)
  landscape.js    paysage (calcul) : exposition au vent, rugosité et types de surface, canopée, statistiques par parcelle
  landscapeui.js  paysage et parcelles (interface, parcelles cadastrales IGN)
  roofs.js        toits : pente, orientation, surface réelle, exposition et potentiel solaire (kWh/an) par bâtiment
  solarcore.js    calculs solaires purs : irradiation, part reçue, ombrage, production, simulation d'un toit, répartition mensuelle
  toponyms.js, toponymscore.js   noms de lieux de la BD TOPO en étiquettes dans la scène 3D
  pools.js, poolscore.js         piscines (couleur de l'orthophoto + contrôle LiDAR), estimation indicative
  batch.js, ratelimit.js, copcio.js   chargement : requêtes fusionnées, cadence commune, lecture COPC
  mapreset.js                    bouton de remise à zéro de la carte
  emptystate.js                  note d'attente du sol dans les sections de la vue 3D
  publish.sh                     (racine) publie l'application sur le dépôt public : ./publish.sh (simulation) puis ./publish.sh --push "message"
  massing.js, massingcore.js     volume de projet : emprise dessinée, hauteur, ombre portée
  earthwork.js, earthworkcore.js déblai / remblai d'une plateforme : volumes, foisonnement, talus, équilibre
  floodcore.js    montée des eaux : sources (plans d'eau, mer, cuvettes), profondeur, courbe niveau → surface
  undo.js         annuler / rétablir le dernier point d'une mesure ou d'un tracé
  touch.js        écran tactile : bouton tourner / déplacer de la vue 3D
  sky.js          ciel et brume selon l'heure du soleil
  stereo.js       stéréo 3D : anaglyphe rouge/cyan ou côte à côte
  loadstats.js    débit, volume et temps restant pendant le chargement
  status.js       état de l'application (version, rendu 3D, mémoire, stockage) dans les Réglages
  kiosk.js        mode kiosque : ?kiosk=0942-6538 ouvre la dalle sans interface, avec orbite lente (Échap pour sortir)
  night.js        mode nuit de la vue 3D (ciel sombre, points atténués)
  units.js        unités d'affichage : mètres / pieds, degrés / pourcentage (mémorisées)
  prefs.js        dialogue Réglages : unités, texte plus grand, contraste élevé, animations réduites, cache hors ligne, usage
  usage.js        statistiques d'usage locales (dalles ouvertes, temps en 3D), jamais envoyées
  recent.js       dernières dalles ouvertes (8 au plus), rouvrables en un clic
  tilecard.js     fiche de la dalle : points, densité, altitudes, date du fichier LAS, lien IGN
  welcome.js      aide d'accueil en trois étapes (rouvrable avec le bouton « ? »)
  compass.js      boussole partagée par la carte et la vue 3D
  gmaps.js        mode « ouvrir dans Google Maps » (carte et 3D)
  about.js        menu « À propos » (auteur, contact, version : source unique)
  prewarm.js      préchauffage du cache de hiérarchie des dalles survolées ou sélectionnées
  scenes.js       scènes 3D enregistrées (scenesData.js : logique pure)
  settings.js     réglages mémorisés entre deux sessions
  placesData.js, searchData.js   logique pure des lieux et de la recherche
  panel.js        panneau latéral, liste des dalles, bascule carte ⇄ 3D, thème
tests/            tests exécutés dans le navigateur (ci.mjs : lancement automatique, utilisé par .github/workflows/tests.yml, non exécuté ici)
```

## À propos

Serge Retkowsky — serger92@icloud.com — V1.0 — 19/12/2026 (menu « i » de la barre du haut ; les valeurs sont dans `js/about.js`).
Le curseur de la souris est une flèche partout (barre de saisie dans les champs de texte, croix pendant une mesure).

## Tests

`manifest.webmanifest` et `icons/` rendent l'application installable. `sw.js` (à la racine) est un service worker : l'application et ses bibliothèques s'ouvrent sans réseau, et les morceaux de dalles déjà lus sont gardés (jusqu'à 4000 entrées, les plus anciennes sont retirées d'abord). Rien n'est exporté : c'est le cache du navigateur, qu'on peut vider dans Réglages. Les unités s'appliquent aux mesures, à l'échelle et à la fiche ; certains textes secondaires (par exemple l'info-bulle des courbes de niveau) restent en mètres. Les Réglages offrent aussi trois thèmes (sombre, clair, carte papier) et trois tailles du dock. L'écran des téléphones est géré par une mise en page adaptée (en-tête sur deux lignes, cartes repliées).

Avec le serveur lancé : <http://localhost:8766/tests/> (215 tests). Ils couvrent le planificateur de chargement (budget, convergence, régression sur l'éviction),
la grille du sol et la pente, les courbes de niveau, la sélection de bâtiment (connexité et emprise), le soleil (solstices, heure légale) et les ombres, les volumes, la visibilité, l'échantillonnage de l'orthophoto, la géométrie (Lambert-93), les mesures, la fusion incrémentale (avec un test de
performance), les lieux, les scènes, la recherche et les pavés. Ce qui touche à WebGL et au réseau est vérifié à la main dans le navigateur.

## Fonctionnement du chargement

Les dalles LiDAR HD sont des fichiers COPC (LAZ organisé en octree). Le navigateur ne télécharge que les nœuds utiles, par
requêtes HTTP Range, décompressés dans des workers. Le planificateur choisit les nœuds selon leur taille à l'écran, dans la limite
du budget de points, et décharge ceux qui sortent de la vue. La hiérarchie des dalles déjà ouvertes est gardée dans IndexedDB.

## Données et services

| Service | Usage |
|---|---|
| IGN Géoplateforme (WFS, WMTS, géocodage) | dalles LiDAR HD (COPC), métadonnées, fonds et couches, BD TOPO, recherche de lieu |
| OpenStreetMap (tuiles, Overpass) | fond de carte, tracés optionnels, sommets et cols nommés (au clic) |
| Open-Meteo | météo et neige du lieu : seules les coordonnées arrondies et l'altitude du centre de la scène sont envoyées, au clic |
| (aucun CDN) | bibliothèques hébergées dans vendor/ : MapLibre GL, deck.gl, copc, laz-perf, proj4 (copies d'esm.sh en version « bundle »), plus le décodeur laz-perf.wasm |

Sources : © IGN (Licence Ouverte Etalab) ; © contributeurs OpenStreetMap (ODbL). Les services publics peuvent limiter le débit :
quelques requêtes refusées sont normales et reprises automatiquement.

## Limites connues

- La première ouverture d'une dalle peut prendre 5 à 10 s (lecture de la hiérarchie) ; les suivantes utilisent le cache.
- L'Eye-Dome Lighting est réglé à l'œil sur quelques dalles ; ajuster le curseur « Relief EDL » si besoin.
- Lieux, scènes et réglages restent dans le navigateur utilisé (pas de synchronisation).
- La hauteur d'un bâtiment est une estimation (toit au 90e centile moins sol médian) ; la BD TOPO donne la hauteur à la gouttière, le LiDAR au faîtage : un écart de quelques mètres est normal.
- Les ombres sont calculées sur une grille de 4 m (modèle numérique de surface) : les façades et les petits détails sont approximés ; la visibilité et les volumes utilisent la même grille.
- La couleur « Orthophoto » est l'imagerie IGN actuelle ; elle peut différer de la date d'acquisition du LiDAR (arbres, travaux).
- Le bouton « Ma position » n'a été testé que dans le cas où l'autorisation est refusée.
