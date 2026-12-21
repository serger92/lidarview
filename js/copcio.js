// Lecture COPC, partie sans réseau (testable seule) : réglages du worker, clé de cache d'un nœud, verdict sur une réponse HTTP,
// découpage du tampon d'un lot par nœud, repérage de la queue du fichier (EVLR) pour ouvrir une dalle en 2 requêtes.
export const NODE_CACHE = 'copc-v3'; // cache hors ligne par nœud (octets compressés), tenu par worker.js ; sw.js n'y touche pas
export const MAX_NODES = 4000; // plafond en nombre d'entrées (médiane mesurée d'un nœud : 60 à 210 ko)
export const HEAD_LEN = 65536; // premier bloc lu : en-tête LAS + VLR (même taille que copc)
export const TAIL_MAX = 2 << 20; // queue du fichier (EVLR : hiérarchie) lue d'un coup jusqu'à 2 Mo ; au-delà, repli plage par plage
export const IDLE_MS = 12000; // silence toléré sur une requête (pas de délai total : un gros lot peut durer)
export const THROTTLE_MS = 5500; // pause conseillée à la page après un 429/503 (le serveur refuse tout pendant 5 s)
export const RETRY_MS = 800; // attente avant l'unique reprise d'une erreur réseau ordinaire

// Clé de cache d'un nœud : URL de la dalle (sans ancre : le cache l'ignore, tout se confondrait) + position et longueur dans le fichier
export const nodeKey = (url, node) => String(url).split('#')[0] + '?__node=' + node.pointDataOffset + '-' + node.pointDataLength;
// Seules les adresses http(s) peuvent être rangées dans un cache
export const cacheable = (url) => /^https?:\/\//i.test(String(url));
// Nombre d'entrées à supprimer (les plus anciennes d'abord) pour revenir sous le plafond
export const purgeCount = (count, max = MAX_NODES) => Math.max(0, count - Math.max(0, Math.floor(max)));

// Statut d'une réponse à une requête Range : 'partial' (206), 'full' (200), 'limited' (429/503 : limite de débit), 'bad' (le reste)
export const httpKind = (status) => (status === 206 ? 'partial' : status === 200 ? 'full' : status === 429 || status === 503 ? 'limited' : 'bad');
// Longueur reçue acceptable ? Plage exacte : exactement la longueur demandée, en 206 comme en 200 (un 200 plus long serait le fichier entier).
// Plage « au plus » (premier bloc d'un fichier plus court que 64 ko) : non vide et pas plus longue ; un 200 n'y est admis que depuis l'octet 0.
export function lengthOk(kind, got, want, exact = true, begin = 0) {
  if (kind !== 'partial' && kind !== 'full') return false;
  if (exact) return got === want;
  return got > 0 && got <= want && (kind === 'partial' || begin === 0);
}

// ---------- Lot de nœuds : une seule plage, découpée nœud par nœud ----------
export const byOffset = (a, b) => a.node.pointDataOffset - b.node.pointDataOffset;
// Plage [begin, end) couvrant les éléments { node } donnés ; null s'il n'y en a pas
export function spanOf(items) {
  let begin = Infinity, end = -1;
  for (const it of items) { begin = Math.min(begin, it.node.pointDataOffset); end = Math.max(end, it.node.pointDataOffset + it.node.pointDataLength); }
  return end < 0 ? null : { begin, end };
}
// Les nœuds (triés) se suivent-ils sans trou ni recouvrement ?
export function contiguous(items) {
  for (let i = 1; i < items.length; i++) if (items[i].node.pointDataOffset !== items[i - 1].node.pointDataOffset + items[i - 1].node.pointDataLength) return false;
  return true;
}
// Octets d'un nœud dans le tampon d'un lot qui commence à l'octet « begin » du fichier et dont « got » octets sont arrivés ;
// null tant que le nœud n'est pas entièrement reçu (ou s'il n'est pas dans cette plage)
export function sliceNode(buf, begin, got, node) {
  const a = node.pointDataOffset - begin, b = a + node.pointDataLength;
  return node.pointDataLength > 0 && a >= 0 && b <= got && b <= buf.length ? buf.subarray(a, b) : null;
}
// Getter local pour copc : sert les octets déjà en mémoire (« bytes » commence à l'octet « begin » du fichier), jamais le réseau
export function subGetter(bytes, begin) {
  return async (b, e) => {
    if (!(b >= begin && e >= b && e <= begin + bytes.length)) throw new Error('lecture hors du tampon');
    return bytes.subarray(b - begin, e - begin);
  };
}

// ---------- Ouverture en 2 requêtes : premier bloc + queue du fichier ----------
const u64 = (dv, o) => dv.getUint32(o + 4, true) * 4294967296 + dv.getUint32(o, true);
// Position et nombre des EVLR d'après l'en-tête LAS 1.4 (octets 235 et 243) ; null si l'en-tête ne permet pas de le dire
export function tailInfo(head) {
  if (!head || head.length < 375) return null;
  if (head[0] !== 76 || head[1] !== 65 || head[2] !== 83 || head[3] !== 70) return null; // signature « LASF »
  if (head[24] !== 1 || head[25] < 4) return null; // les EVLR n'existent qu'à partir de LAS 1.4
  const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const offset = u64(dv, 235), count = dv.getUint32(243, true);
  if (!count || count > 256 || offset < 375 || !Number.isSafeInteger(offset)) return null;
  return { offset, count };
}
// Parcourt les « count » EVLR d'une queue de fichier ; null si l'un d'eux dépasse (queue tronquée ou fausse : on ne s'en sert pas)
export function evlrWalk(tail, count) {
  const dv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength), out = [];
  let pos = 0;
  for (let i = 0; i < count; i++) {
    if (pos + 60 > tail.length) return null;
    const length = u64(dv, pos + 20);
    if (!Number.isSafeInteger(length) || pos + 60 + length > tail.length) return null;
    let userId = '';
    for (let k = pos + 2; k < pos + 18 && tail[k]; k++) userId += String.fromCharCode(tail[k]);
    out.push({ userId, recordId: dv.getUint16(pos + 18, true), offset: pos + 60, length });
    pos += 60 + length;
  }
  return out;
}
// Copie des octets [b, e) du fichier pris dans un bloc en mémoire { at, bytes } ; null si la plage n'y est pas entièrement
export const blockSlice = (block, b, e) => (block && b >= block.at && e >= b && e <= block.at + block.bytes.length ? block.bytes.slice(b - block.at, e - block.at) : null);
