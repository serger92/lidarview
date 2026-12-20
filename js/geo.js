import proj4 from 'proj4';

// Lambert-93 (EPSG:2154) ⇄ WGS84
proj4.defs('EPSG:2154', '+proj=lcc +lat_0=46.5 +lon_0=3 +lat_1=49 +lat_2=44 +x_0=700000 +y_0=6600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs');
export const toWgs = proj4('EPSG:2154', 'EPSG:4326');
export const toL93 = proj4('EPSG:4326', 'EPSG:2154');

// « 0942-6539 » = coin nord-ouest en km (x = 942 000, y = 6 539 000) ; la dalle fait 1 km × 1 km
export const tileBBox = (id) => {
  const [x, y] = id.split('-').map(Number);
  return [x * 1000, y * 1000 - 1000, x * 1000 + 1000, y * 1000];
};
