// Services tiers contactés par l'application : à quoi ils servent et ce qu'ils reçoivent. Aucun n'appartient à l'auteur.
// Liste affichée dans les réglages (« Services contactés ») ; à tenir à jour avec la politique de sécurité de index.html.
export const SERVICES = [
  { hosts: 'data.geopf.fr, apicarto.ign.fr', role: 'IGN : dalles LiDAR, cartes, cadastre, noms de lieux, urbanisme, recherche d\'adresses', sent: 'Zone affichée ou emprise des dalles, texte de recherche à chaque frappe, centre de la carte' },
  { hosts: 'tile.openstreetmap.org, a.tile.openstreetmap.fr, a.tile-cyclosm.openstreetmap.fr, tile.opentopomap.org', role: 'Fonds de carte OpenStreetMap, CyclOSM, OpenTopoMap', sent: 'Adresse IP et numéros des tuiles affichées' },
  { hosts: 'server.arcgisonline.com', role: 'Fonds de carte Esri (satellite, plan, topographie, gris)', sent: 'Adresse IP et numéros des tuiles affichées' },
  { hosts: 'overpass-api.de, overpass.openstreetmap.fr, overpass.kumi.systems, overpass.private.coffee', role: 'Données OpenStreetMap (sommets, patrimoine, bâti, routes)', sent: 'Emprise de la scène' },
  { hosts: 'api.open-meteo.com, archive-api.open-meteo.com, air-quality-api.open-meteo.com', role: 'Météo, ensoleillement, qualité de l\'air', sent: 'Coordonnées du centre de la scène' },
  { hosts: 'georisques.gouv.fr, www.georisques.gouv.fr', role: 'Risques naturels et technologiques', sent: 'Centre et rayon de la scène' },
  { hosts: 'hubeau.eaufrance.fr', role: 'Stations hydrométriques et nappes', sent: 'Emprise de la scène' },
  { hosts: 'data.ademe.fr', role: 'Diagnostics de performance énergétique (DPE)', sent: 'Centre et rayon de la scène' },
  { hosts: 'geo.api.gouv.fr, recherche-entreprises.api.gouv.fr', role: 'Commune, population, entreprises proches', sent: 'Coordonnées du centre de la scène' },
  { hosts: 'www.data.gouv.fr, tabular-api.data.gouv.fr, static.data.gouv.fr', role: 'Ventes immobilières (DVF), résultats électoraux', sent: 'Emprise de la scène' },
  { hosts: 'www.google.com', role: 'Ouverture d\'un point dans Google Maps (seulement quand tu le demandes)', sent: 'Coordonnées du point choisi' },
];
