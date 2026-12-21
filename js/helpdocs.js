// Documentation en ligne (français et anglais). Mini-balisage : « - » = puce, **gras**, une ligne vide sépare les paragraphes.
export const DOCS = {
  fr: [
    { id: 'start', title: 'Démarrage', md: `LidarView affiche en 3D les nuages de points **LiDAR HD** de l'IGN (données ouvertes) : chaque point est une mesure laser du sol, des bâtiments ou de la végétation.

- **1. Trouver une zone** : cherche un lieu ou une adresse en haut de l'écran, ou déplace la carte (glisser, molette, pavé en bas à droite).
- **2. Charger une dalle** : à partir du zoom 13 la grille des dalles (1 km × 1 km) apparaît. Un clic sur une dalle la charge.
- **3. Explorer** : la vue 3D s'ouvre. Tourne avec le clic gauche, déplace avec le clic droit, zoome à la molette.
- **4. Analyser** : le rail d'icônes à gauche ouvre les outils (mesures, relief, bâtiments, données ouvertes…).

La couche « Couverture LiDAR HD » montre où les données sont publiées. Le bouton **?** rouvre l'aide d'accueil en trois étapes ; le bouton **Documentation** ouvre cette page.` },
    { id: 'map', title: 'La carte et les dalles', md: `- **Fonds** : orthophoto IGN, plan IGN, OpenStreetMap et photos aériennes anciennes (1950 à 2020) pour voir l'évolution d'un lieu. Le groupe « Autres fonds de carte (sans clé) » ajoute le satellite, le plan routier et la carte topographique d'Esri (dont gris clair et gris sombre), CyclOSM et OpenStreetMap France ; ils sont aussi proposés dans la vue comparée. Les cartes qui exigent une clé d'accès personnelle (HERE, Google, Mapbox…) ne sont pas incluses.
- **Couches** : couverture LiDAR HD, cadastre, routes et chemins, voies ferrées, hydrographie, toponymes.
- **Survol d'une dalle** : date d'acquisition, capteur et densité de points.
- **Sélection multiple** : coche « Sélection multiple de dalles » (ou Maj + clic), choisis plusieurs dalles puis « Charger N dalles ». Le bouton **Quartier** charge la dalle ouverte et ses huit voisines (3 × 3 km).
- **Lieux enregistrés** : l'étoile mémorise la vue de la carte ; un clic la rouvre.
- **Google Maps** : active le bouton puis clique un point (carte ou nuage 3D) pour l'ouvrir dans Google Maps.
- **Boussole** : l'aiguille indique le nord ; un clic remet la carte au nord.` },
    { id: 'view3d', title: 'La vue 3D', md: `**Navigation** : clic gauche = tourner, clic droit = déplacer, molette = zoom. Les pavés en bas à droite font la même chose au clic ; le clavier aussi :

- Flèches : déplacer. Maj + flèches : pivoter et incliner. **+** / **-** : zoom.
- **T** : vue de dessus. **H** : vue d'ensemble. **N** : nord. **C** : recentrer.
- **?** : liste des raccourcis. **1…0** : sections du rail. **S P I G B** : boutons du dock. **K** : liste. **Ctrl/Cmd + K**, ou la loupe en haut du rail : **recherche d'outil**. Tape « pente », « arbre » ou « inondation » : Entrée ouvre la bonne section et met le réglage en évidence, sans l'activer.
- **Mode simple ou expert** : le mode simple ne montre que sept sections essentielles ; le bouton **+** au bas du rail (ou Réglages › Interface) affiche toutes les autres. La recherche d'outil trouve tout dans les deux modes.
- **L** : balayage LiDAR (le nuage se révèle depuis le centre). **Échap** : quitte le mode en cours.

**Interagir** : survol d'un point = classe, altitude, hauteur au-dessus du sol. Double-clic = recentre et tourne autour du point. Clic sur un bâtiment = surligne (hauteur LiDAR et BD TOPO, altitude du toit). La mini-carte en bas à droite montre la zone vue ; un clic recentre.

**Affichage** : couleur (classe, altitude, intensité, orthophoto, « Maquette »), taille des points (automatique ou réglable), éclairage **Eye-Dome Lighting**, brume de profondeur, échelle d'altitude, mode nuit, préréglages (Relief, Végétation, Archéologie, Nuit, Maquette).

**Classes LiDAR** : coche ou décoche les classes (sol, végétation, bâtiments, eau, points non classés…) pour les masquer. Le **filtre d'altitude** et la **coupe** (tranche) isolent une couche ; la coupe en direct dessine son plan et peut balayer la scène.

**Vue comparée** : écran partagé nuage | orthophoto (ou carte satellite) avec caméras synchronisées. **Avant / après** : rideau entre la photo actuelle et une photo ancienne.

**Stéréo 3D** : anaglyphe rouge/cyan ou côte à côte.

**Noms de lieux** : coche « Afficher les noms dans la scène » pour poser dans la vue 3D les noms de la BD TOPO de l'IGN — villages, hameaux et quartiers, sommets et cols, cours et plans d'eau, lieux-dits. Choisis les familles à montrer et la **densité** (peu, normal, beaucoup) : les noms les plus importants sont gardés, ceux qui se chevaucheraient sont écartés.

**Piscines** : détection indicative des piscines extérieures de la scène. L'orthophoto IGN est analysée par couleur (eau turquoise ou bleue), puis chaque bassin est contrôlé avec le LiDAR : il doit être au sol et sur terrain plat, pas sur un toit ; une densité de points plus faible qu'autour ou des points classés eau renforcent la confiance. Le tableau donne confiance (probable ou possible), surface et dimensions ; un clic centre la vue sur le bassin. Réglages : sensibilité et surface minimale. C'est une estimation : bassins couverts, bâchés ou sous les arbres non vus ; bâches et toits bleus peuvent tromper. Seule l'emprise de la scène est envoyée à la Géoplateforme.` },
    { id: 'measure', title: 'Mesures et analyses', md: `Section **Mesures** du rail :

- **Point** : attributs (classe, altitude, hauteur). **Distance** et **surface** : clique plusieurs points. **Profil en long** : coupe verticale le long d'une ligne, avec pente maximale.
- **Volume** : déblai et remblai par rapport à une altitude de référence ; volume du bâti et de la végétation.
- **Visibilité** : surfaces visibles depuis un point (hauteur d'œil et rayon réglables). **Ligne de vue** entre deux points, avec l'obstacle localisé.
- **Analyses de zone** : pente moyenne, orientation dominante, dénivelé d'un polygone, couverture de canopée, hauteur moyenne et arbre le plus haut.
- **Lasso** : sélectionne des points pour les masquer, les isoler ou en calculer les statistiques.
- **Histogramme d'altitudes** : glisse sur l'histogramme pour filtrer.
- **Statistiques de la scène** : classes, altitudes, emprise, densité.

Les unités (mètres ou pieds, degrés ou pourcentage) se changent dans les **Réglages**.

**Annuler / rétablir** : pendant une mesure ou un tracé de chemin, **Ctrl/Cmd + Z** (ou Retour arrière) retire le dernier point et **Ctrl/Cmd + Maj + Z** (ou Ctrl + Y) le remet.` },
    { id: 'relief', title: 'Relief fin et eau', md: `- **Courbes de niveau** (équidistance de 5 à 50 m) et **Terrain nu** (sol seul).
- **Relief local (LRM)** : fait apparaître talus, murets et anciens chemins sous les arbres.
- **Détections du terrain** : ombrage multidirectionnel, ouverture du ciel, anomalies, lignes électriques, parois, humidité.
- **Écoulement de l'eau** : réseau de ruissellement, cuvettes, chemin aval et bassin versant depuis un point.
- **Montée des eaux** : niveau réglable ; l'eau se propage depuis les plans d'eau et la surface inondée est calculée.
- **Sommets et cols** (OpenStreetMap) avec étiquettes 3D, table d'orientation et panorama à 360°.
- **Météo et neige** du lieu (Open-Meteo, au clic).` },
    { id: 'buildings', title: 'Bâtiments, toits et arbres', md: `- **Bâtiments** de la BD TOPO ou d'OpenStreetMap, posés sur le sol. **Bâtiments par hauteur** : colorés selon leur hauteur, avec étiquettes et filtre min/max.
- **Toits** : pente, orientation, surface réelle et exposition solaire par bâtiment, avec le **potentiel solaire** estimé en kWh par an (moitié du toit équipée, irradiation mesurée par Open-Meteo, ombre des voisins approchée). C'est une estimation indicative, pas une étude de faisabilité.
- **Arbres** : inventaire des cimes, hauteur et houppier. **Paysage et parcelles** : exposition au vent, rugosité, types de surface, statistiques par parcelle cadastrale.
- **Points aberrants** : les points isolés en l'air (oiseaux, drones, bruit) peuvent être repérés et masqués.

**Volume de projet** : dessine l'emprise d'un bâtiment ou d'une extension dans la vue 3D (polygone clic par clic, ou **Rectangle** en deux clics), règle sa **hauteur** et sa base, et lis son emprise, son volume, ses altitudes et une surface de plancher indicative. Son **ombre portée** suit la date et l'heure de « Soleil et ombres » (ou les solstices à midi solaire) et indique combien de bâtiments voisins elle touche ; c'est une esquisse à toit plat sur sol plan, qui ne remplace ni un permis ni une étude.

**Montée des eaux pas à pas** : niveau réglable au curseur, par les boutons − / + (pas de 0,1 à 1 m) ou par saisie directe, avec une animation pas à pas (vitesse réglable, pause). Trois sources au choix (**plans d'eau**, **mer** reliée au bord de la scène, **cuvettes comprises**), eau colorée selon sa profondeur, surface et volume approximatif, **bâtiments touchés** surlignés et listés (clic = recentrer), et courbe niveau → surface inondée et bâtiments touchés. Simulation géométrique indicative : ni débit, ni digues, ni réseau pluvial.` },
    { id: 'sun', title: 'Soleil, ombres et ciel', md: `Section **Soleil et ombres** : choisis la date et l'heure légale ; les ombres portées sont calculées sur la surface du terrain et du bâti. Un bouton anime la journée. Le ciel et la brume suivent l'heure du soleil. Le **mode nuit** assombrit le ciel et atténue les points.` },
    { id: 'opendata', title: 'Données ouvertes', md: `Cette section superpose à la scène des **données publiques** ; coche une couche pour la charger autour de la zone. Chaque couche affiche un résumé, une légende et une liste cliquable.

- **Immobilier** : ventes DVF (prix médian au m², évolution par année, détail des ventes).
- **Urbanisme** : zonage PLU, servitudes d'utilité publique, patrimoine (monuments, sites), archéologie.
- **Risques et environnement** : Géorisques, Natura 2000 et ZNIEFF, sols pollués et anciens sites industriels, Hub'Eau (stations hydrologiques), occupation du sol CORINE, climat et qualité de l'air.
- **Énergie** : diagnostics de performance énergétique (DPE) ; lignes, postes et installations électriques, gaz.
- **Vie locale** : population et entreprises (SIRENE), transports (arrêts, gares, bornes de recharge), équipements (éducation, santé, commerces, services, sport) avec **temps à pied** estimé à 80 m par minute.
- **Élections** : présidentielle 2022 (1er et 2nd tour) et législatives 2024 (1er et 2nd tour), **par commune**.

Les données viennent des API publiques indiquées en bas de cette page ; elles peuvent être incomplètes ou en retard, et les listes très longues sont tronquées (le résumé l'indique).` },
    { id: 'tools', title: 'Fiche adresse, constructibilité, comparaison', md: `- **Fiche adresse** (bouton dock) : clique un point de la scène pour réunir bâtiment, altitude, urbanisme, servitudes, risques, énergie et ventes proches, avec les temps à pied vers les transports et équipements.
- **Terrain constructible** (section Bâtiments et crues) : carte **indicative** qui note chaque cellule libre du sol selon la pente, le zonage, les servitudes et les risques. Ce n'est pas un avis d'urbanisme : vérifie auprès de la mairie.
- **Comparaison de deux zones** : « Garder cette zone comme référence », ouvre une autre zone, puis « Comparer avec la référence » : altitude, végétation, bâti, prix médian, ventes, risques, servitudes, DPE F et G, et **logements F/G estimés** (logements de la BD TOPO × part de DPE F/G, une estimation).
- **Quartier** : charge la dalle ouverte et ses huit voisines.` },
    { id: 'save', title: 'Lieux, scènes et partage', md: `- **Lieux** : l'étoile mémorise la vue de la carte.
- **Scènes** : le panneau « Scènes » enregistre dalles, caméra, réglages, filtres, visite et tracés ; un clic les rouvre. Une invitation « Reprendre la dernière scène » s'affiche au démarrage.
- **Lien de partage** : copie un lien qui rouvre la même vue (dalles, caméra, réglages). Il ne contient aucune donnée de nuage : seulement des références aux dalles de l'IGN.
- **Visite guidée** : enregistre des positions de caméra, puis « Lecture » les enchaîne. **Visite virtuelle** : promenade à hauteur d'homme.

Tout est mémorisé dans ton navigateur (localStorage). Rien n'est envoyé à un serveur de LidarView (il n'y en a pas) ; en revanche les cartes et services publics contactés (IGN, OpenStreetMap, Esri, Open-Meteo, Géorisques…) reçoivent l'adresse IP et la zone affichée, comme pour tout site de cartes.` },
    { id: 'export', title: 'Captures, PDF, impression, film', md: `- **Carte** : export **PNG**, export **PDF** et **impression** (boutons de la barre d'outils quand la carte est affichée).
- **Vue 3D** : capture PNG avec échelle, nord et légende.
- **Rapport imprimable** (A4) : vue 3D, statistiques et analyses déjà calculées ; enregistrable en PDF depuis la fenêtre d'impression du navigateur.
- **Film cinématique** : plan-séquence automatique ; enregistrement WebM facultatif. **Mode présentation** : plein écran sans panneaux (Échap pour quitter). **Vol automatique** : orbite ou survol d'un parcours tracé.

L'application n'importe ni n'exporte de fichiers de données (nuages, couches) : seules les images, le PDF et le film sont produits.` },
    { id: 'settings', title: 'Réglages et accessibilité', md: `Le bouton **Réglages** ouvre : unités (mètres ou pieds, degrés ou pourcentage), **texte plus grand**, **contraste élevé**, **animations réduites** (activés d'office si le système les demande), **adaptation de la densité de points à l'appareil**, cache hors ligne, statistiques d'usage locales, état de l'application (version, rendu 3D, mémoire). Le thème clair ou sombre se change en haut à droite, ainsi que la **langue** (français ou anglais). Les réglages d'affichage sont conservés ; « Réglages par défaut » les efface.

Les boutons ont des libellés pour les lecteurs d'écran et le focus clavier est visible.` },
    { id: 'offline', title: 'Hors ligne et confidentialité', md: `LidarView peut s'**installer comme une application** (menu du navigateur : « Installer » ou « Sur l'écran d'accueil ») et s'ouvre alors dans sa propre fenêtre. Sur un écran tactile, la vue 3D se pince pour zoomer et tourne à deux doigts ; un bouton du bandeau du bas bascule le glissement à un doigt entre tourner et déplacer. Les morceaux de dalles déjà lus et les fonds de carte sont gardés en cache : une scène déjà ouverte se rouvre même sans réseau. Les données ouvertes demandent une connexion.

Dans **Réglages › Hors ligne**, « **Précharger la zone visible** » garde en cache les tuiles du fond de carte de la vue actuelle et de deux niveaux de zoom plus fins (240 tuiles au plus, Géoplateforme IGN seulement : les autres serveurs demandent de ne pas télécharger en masse, leurs tuiles sont gardées au fil de la navigation). La ligne « Cette vue » indique combien de tuiles sont déjà prêtes. Une pastille « Hors ligne » ou « Connexion lente » apparaît dans la barre du haut.

Aucun compte, aucune publicité. Tes lieux, scènes et réglages restent dans ton navigateur. Pour afficher des données, l'application contacte les services publics cités ci-dessous (IGN, data.gouv.fr, Géorisques, OpenStreetMap, Open-Meteo…) avec les coordonnées de la zone consultée.` },
    { id: 'help', title: 'Dépannage', md: `- **Rien ne s'affiche en 3D** : il faut un navigateur récent avec WebGL2 (Chrome, Edge, Firefox, Safari). Vérifie l'état du rendu dans les Réglages.
- **Chargement long** : une dalle pèse des dizaines de millions de points. Baisse le budget de points ou la qualité de détail dans les réglages d'affichage.
- **Vue 3D saccadée** : sur un téléphone ou un ordinateur ancien, LidarView mesure les images par seconde pendant tes gestes et, si la vue rame (ou si la mémoire se remplit), baisse tout seul le budget de points d'un cran en te le disant. Il ne le remonte jamais seul et ce changement automatique n'est pas mémorisé. Décoche « Adapter la densité de points à l'appareil » dans les réglages pour le désactiver.
- **Une couche de données reste vide** : le service public est peut-être indisponible ou ne couvre pas la zone ; réessaie plus tard.
- **Résultats « partiels »** : la zone ou la commune est très grande ; les listes sont tronquées.
- **Le lien de partage est invalide** : il a pu être coupé en le copiant ; seuls les liens vers des dalles de l'IGN sont acceptés.
- **Tout remettre à zéro** : « Réglages par défaut » dans les Réglages ; les lieux et scènes se suppriment depuis leurs listes.` },
    { id: 'sources', title: 'Sources et licences', md: `Nuages de points : IGN LiDAR HD, Licence Ouverte. Fonds : IGN Géoplateforme, OpenStreetMap contributors. Données ouvertes : DVF (DGFiP), Géoportail de l'Urbanisme, Géorisques, Hub'Eau, ADEME (DPE), INSEE et SIRENE, CORINE Land Cover, Open-Meteo, résultats électoraux du ministère de l'Intérieur (data.gouv.fr). Rendu : deck.gl, MapLibre, copc.js, proj4.` },
  ],
  en: [
    { id: 'start', title: 'Getting started', md: `LidarView shows IGN's **LiDAR HD** point clouds (French open data) in 3D: each point is a laser measurement of the ground, a building or vegetation.

- **1. Find an area**: search for a place or an address at the top of the screen, or move the map (drag, wheel, pad at the bottom right).
- **2. Load a tile**: from zoom 13 the tile grid (1 km × 1 km) appears. Click a tile to load it.
- **3. Explore**: the 3D view opens. Rotate with the left button, pan with the right button, zoom with the wheel.
- **4. Analyse**: the icon rail on the left opens the tools (measures, relief, buildings, open data…).

The "LiDAR HD coverage" layer shows where data is published. The **?** button reopens the three-step welcome help; the **Documentation** button opens this page.` },
    { id: 'map', title: 'The map and tiles', md: `- **Base maps**: IGN orthophoto, IGN plan, OpenStreetMap and historical aerial photos (1950 to 2020) to see how a place changed. The "Other base maps (no key needed)" group adds Esri satellite, street, topographic and light/dark gray maps, CyclOSM and OpenStreetMap France; they are also offered in the compare view. Maps that require a personal access key (HERE, Google, Mapbox…) are not included.
- **Layers**: LiDAR HD coverage, cadastre, roads and paths, railways, hydrography, place names.
- **Hovering a tile**: acquisition date, sensor and point density.
- **Multiple selection**: tick "Multiple tile selection" (or Shift + click), pick tiles, then "Load N tiles". The **Neighbourhood** button loads the open tile and its eight neighbours (3 × 3 km).
- **Saved places**: the star stores the map view; one click reopens it.
- **Google Maps**: enable the button, then click a point (map or 3D cloud) to open it in Google Maps.
- **Compass**: the needle points north; one click turns the map back to north.` },
    { id: 'view3d', title: 'The 3D view', md: `**Navigation**: left button = rotate, right button = pan, wheel = zoom. The pads at the bottom right do the same on click, and so does the keyboard:

- Arrows: move. Shift + arrows: rotate and tilt. **+** / **-**: zoom.
- **T**: top view. **H**: overview. **N**: north. **C**: recentre.
- **?**: list of shortcuts. **1…0**: rail sections. **S P I G B**: dock buttons. **K**: list. **Ctrl/Cmd + K**, or the magnifier at the top of the rail: **tool search**. Type "slope", "tree" or "flood": Enter opens the right section and highlights the setting, without switching it on.
- **Simple or expert mode**: simple mode only shows seven essential sections; the **+** button at the bottom of the rail (or Settings › Interface) shows all the others. Tool search finds everything in both modes.
- **L**: LiDAR sweep (the cloud reveals itself from the centre). **Esc**: leave the current mode.

**Interact**: hovering a point shows its class, altitude and height above ground. Double-click recentres and orbits around the point. Clicking a building highlights it (LiDAR and BD TOPO height, roof altitude). The mini-map at the bottom right shows the area in view; click to recentre.

**Display**: colour (class, altitude, intensity, orthophoto, "Scale model"), point size (automatic or manual), **Eye-Dome Lighting**, depth fog, altitude scale, night mode, presets (Relief, Vegetation, Archaeology, Night, Scale model).

**LiDAR classes**: tick or untick classes (ground, vegetation, buildings, water, unclassified…) to hide them. The **altitude filter** and the **slice** isolate a layer; the live slice draws its plane and can sweep through the scene.

**Compare view**: split screen cloud | orthophoto (or satellite map) with synchronised cameras. **Before / after**: a curtain between the current photo and an old one.

**3D stereo**: red/cyan anaglyph or side by side.

**Place names**: tick "Show names in the scene" to place IGN BD TOPO names in the 3D view — villages, hamlets and neighbourhoods, summits and passes, rivers and lakes, localities. Choose which families to show and the **density** (few, normal, many): the most important names are kept and those that would overlap are dropped.

**Swimming pools**: indicative detection of the outdoor pools in the scene. The IGN orthophoto is analysed by colour (turquoise or blue water), then each pool is checked against the LiDAR: it must be on the ground and on flat terrain, not on a roof; a lower point density than around it, or points classified as water, raise the confidence. The table gives confidence (likely or possible), area and size; a click centres the view on the pool. Settings: sensitivity and minimum area. It is an estimate: covered pools, pools under a tarp or under trees are not seen; tarps and blue roofs can fool it. Only the scene outline is sent to the Géoplateforme.` },
    { id: 'measure', title: 'Measures and analyses', md: `**Measurements** section of the rail:

- **Point**: attributes (class, altitude, height). **Distance** and **area**: click several points. **Profile**: vertical section along a line, with maximum slope.
- **Volume**: cut and fill against a reference altitude; volume of buildings and vegetation.
- **Viewshed**: surfaces visible from a point (eye height and radius adjustable). **Line of sight** between two points, with the obstacle located.
- **Area analyses**: mean slope, dominant aspect, height difference of a polygon, canopy cover, mean height and tallest tree.
- **Lasso**: select points to hide them, isolate them or compute their statistics.
- **Altitude histogram**: drag on the histogram to filter.
- **Scene statistics**: classes, altitudes, extent, density.

Units (metres or feet, degrees or percent) are changed in **Settings**.

**Undo / redo**: while measuring or drawing a path, **Ctrl/Cmd + Z** (or Backspace) removes the last point and **Ctrl/Cmd + Shift + Z** (or Ctrl + Y) puts it back.` },
    { id: 'relief', title: 'Fine relief and water', md: `- **Contour lines** (5 to 50 m interval) and **Bare terrain** (ground only).
- **Local relief (LRM)**: reveals banks, small walls and old paths under trees.
- **Terrain detections**: multi-directional hillshade, sky openness, anomalies, power lines, rock faces, moisture.
- **Water flow**: runoff network, sinks, downstream path and catchment from a point.
- **Flood rise**: adjustable level; water spreads from water bodies and the flooded area is computed.
- **Peaks and passes** (OpenStreetMap) with 3D labels, orientation table and 360° panorama.
- **Weather and snow** for the place (Open-Meteo, on click).` },
    { id: 'buildings', title: 'Buildings, roofs and trees', md: `- **Buildings** from BD TOPO or OpenStreetMap, placed on the ground. **Buildings by height**: coloured by height, with labels and a min/max filter.
- **Roofs**: slope, aspect, real surface and solar exposure per building, with the estimated **solar potential** in kWh per year (half of the roof fitted, irradiation measured by Open-Meteo, approximate shade from neighbours). It is an indicative estimate, not a feasibility study.
- **Trees**: crown inventory, height and crown size. **Landscape and parcels**: wind exposure, roughness, surface types, statistics per cadastral parcel.
- **Outliers**: isolated points in the air (birds, drones, noise) can be detected and hidden.

**Project massing**: draw the footprint of a building or an extension in the 3D view (a polygon click by click, or a two-click **Rectangle**), set its **height** and base, and read its footprint, volume, elevations and an indicative floor area. Its **cast shadow** follows the date and time from “Sun and shadows” (or the solstices at solar noon) and tells how many neighbouring buildings it reaches; this is a flat-roof sketch on flat ground and replaces neither a building permit nor a study.

**Step-by-step rising water**: set the level with the slider, the − / + buttons (steps of 0.1 to 1 m) or by typing it, and play a stepped animation (adjustable speed, pause). Choose among three sources (**water bodies**, **sea** connected to the scene edge, **hollows included**); the water is coloured by depth, with flooded area and approximate volume, **buildings reached** highlighted and listed (click to recentre), and a level → flooded area and buildings reached curve. Indicative geometric simulation: no flow, no levees, no storm drains.` },
    { id: 'sun', title: 'Sun, shadows and sky', md: `**Sun and shadows** section: choose the date and legal time; cast shadows are computed on the terrain and building surface. A button animates the day. The sky and haze follow the sun's time. **Night mode** darkens the sky and dims the points.` },
    { id: 'opendata', title: 'Open data', md: `This section overlays **public data** on the scene; tick a layer to load it around the area. Each layer shows a summary, a legend and a clickable list.

- **Real estate**: DVF sales (median price per m², trend by year, sale details).
- **Planning**: PLU zoning, public easements, heritage (monuments, sites), archaeology.
- **Risks and environment**: Géorisques, Natura 2000 and ZNIEFF, polluted sites and former industrial sites, Hub'Eau (hydrological stations), CORINE land cover, climate and air quality.
- **Energy**: energy performance certificates (DPE); power lines, substations and installations, gas.
- **Local life**: population and businesses (SIRENE), transport (stops, stations, charging points), amenities (education, health, shops, services, sport) with an estimated **walking time** at 80 m per minute.
- **Elections**: 2022 presidential (rounds 1 and 2) and 2024 legislative (rounds 1 and 2), **by municipality**.

Data comes from the public APIs listed at the bottom of this page; it can be incomplete or out of date, and very long lists are truncated (the summary says so).` },
    { id: 'tools', title: 'Address card, buildability, comparison', md: `- **Address card** (dock button): click a point in the scene to gather building, altitude, planning, easements, risks, energy and nearby sales, with walking times to transport and amenities.
- **Buildable land** (Buildings and floods section): an **indicative** map scoring each free ground cell by slope, zoning, easements and risks. It is not planning advice: check with the town hall.
- **Compare two areas**: "Keep this area as the reference", open another area, then "Compare with the reference": altitude, vegetation, buildings, median price, sales, risks, easements, DPE F and G, and **estimated F/G dwellings** (BD TOPO dwellings × share of F/G DPE, an estimate).
- **Neighbourhood**: loads the open tile and its eight neighbours.` },
    { id: 'save', title: 'Places, scenes and sharing', md: `- **Places**: the star stores the map view.
- **Scenes**: the "Scenes" panel saves tiles, camera, settings, filters, tour and traces; one click reopens them. A "Resume the last scene" prompt appears at start-up.
- **Share link**: copies a link that reopens the same view (tiles, camera, settings). It holds no point-cloud data: only references to IGN tiles.
- **Guided tour**: record camera positions, then "Play" chains them. **Virtual tour**: a walk at human height.

Everything is stored in your browser (localStorage). Nothing is sent to a LidarView server (there is none); however the public maps and services contacted (IGN, OpenStreetMap, Esri, Open-Meteo, Géorisques…) receive your IP address and the displayed area, as with any mapping site.` },
    { id: 'export', title: 'Captures, PDF, print, film', md: `- **Map**: **PNG** export, **PDF** export and **print** (toolbar buttons while the map is shown).
- **3D view**: PNG capture with scale, north arrow and legend.
- **Printable report** (A4): 3D view, statistics and analyses already computed; can be saved as PDF from the browser's print dialog.
- **Cinematic film**: automatic one-take shot; optional WebM recording. **Presentation mode**: full screen without panels (Esc to leave). **Auto flight**: orbit or fly over a drawn path.

The application neither imports nor exports data files (clouds, layers): only images, PDF and film are produced.` },
    { id: 'settings', title: 'Settings and accessibility', md: `The **Settings** button opens: units (metres or feet, degrees or percent), **larger text**, **high contrast**, **reduced motion** (switched on automatically when the system asks for them), **point density adapted to the device**, offline cache, local usage statistics, application status (version, 3D rendering, memory). The light or dark theme is switched at the top right, as is the **language** (French or English). Display settings are kept; "Default settings" clears them.

Buttons have labels for screen readers and keyboard focus is visible.` },
    { id: 'offline', title: 'Offline and privacy', md: `LidarView can be **installed as an app** (browser menu: "Install" or "Add to Home Screen") and then opens in its own window. On a touch screen, pinch the 3D view to zoom and rotate it with two fingers; a button in the bottom bar switches one-finger drag between rotating and moving. Tile chunks already read and base-map images are cached: a scene already opened reopens even without a network. Open data needs a connection.

In **Settings › Offline**, "**Preload the visible area**" keeps the base-map tiles of the current view and of two finer zoom levels in the cache (240 tiles at most, IGN Géoplateforme only: other servers ask not to be downloaded in bulk, their tiles are kept as you browse). The "This view" line shows how many tiles are already ready. An "Offline" or "Slow connection" badge appears in the top bar.

No account, no advertising. Your places, scenes and settings stay in your browser. To show data, the application contacts the public services named below (IGN, data.gouv.fr, Géorisques, OpenStreetMap, Open-Meteo…) with the coordinates of the area you are viewing.` },
    { id: 'help', title: 'Troubleshooting', md: `- **Nothing shows in 3D**: you need a recent browser with WebGL2 (Chrome, Edge, Firefox, Safari). Check the rendering status in Settings.
- **Slow loading**: a tile holds tens of millions of points. Lower the point budget or the detail level in the display settings.
- **Choppy 3D view**: on a phone or an older computer, LidarView measures the frames per second during your gestures and, if the view lags (or the memory fills up), lowers the point budget by one step by itself and tells you. It never raises it again on its own, and this automatic change is not saved. Untick "Adapt point density to the device" in Settings to turn it off.
- **A data layer stays empty**: the public service may be down or may not cover the area; try again later.
- **"Partial" results**: the area or municipality is very large; lists are truncated.
- **The share link is invalid**: it may have been cut when copied; only links to IGN tiles are accepted.
- **Reset everything**: "Default settings" in Settings; places and scenes are deleted from their lists.` },
    { id: 'sources', title: 'Sources and licences', md: `Point clouds: IGN LiDAR HD, Open Licence. Base maps: IGN Géoplateforme, OpenStreetMap contributors. Open data: DVF (DGFiP), Géoportail de l'Urbanisme, Géorisques, Hub'Eau, ADEME (DPE), INSEE and SIRENE, CORINE Land Cover, Open-Meteo, election results from the French Ministry of the Interior (data.gouv.fr). Rendering: deck.gl, MapLibre, copc.js, proj4.` },
  ],
};

// Mini-balisage → blocs : { t: 'p'|'ul', items|text } avec segments [{ b, s }]
const inline = (s) => s.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((x) => (x.startsWith('**') ? { b: true, s: x.slice(2, -2) } : { s: x }));
export function parseMd(md) {
  const out = []; let ul = null;
  for (const line of md.split('\n')) {
    if (/^- /.test(line)) { if (!ul) { ul = { t: 'ul', items: [] }; out.push(ul); } ul.items.push(inline(line.slice(2))); continue; }
    ul = null;
    if (line.trim()) out.push({ t: 'p', text: inline(line) });
  }
  return out;
}
export const plain = (md) => md.replace(/\*\*/g, '').replace(/^- /gm, '');
// Sections dont le titre ou le texte contient tous les mots (sans accents ni casse)
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function filterDocs(sections, q) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return sections;
  return sections.filter((s) => { const h = norm(s.title + ' ' + plain(s.md)); return words.every((w) => h.includes(w)); });
}
