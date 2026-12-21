// Cadence des requêtes vers le serveur de l'IGN : seau à jetons commun à tous les workers (chargement et préchauffage).
// Logique pure : l'horloge est injectée (now en millisecondes), donc testable seule.
//
// Constat (mesures curl) : le serveur accepte une rafale de 10 requêtes, puis environ 1,2 à 2 requêtes par seconde ;
// au-delà il répond 429 pendant 5 s à TOUTES les requêtes. On reste donc en dessous, et on se tait pendant la pénalité.

export const RATE = {
  burst: 6, // réserve : requêtes possibles d'un coup
  perSec: 1.5, // recharge, en jetons par seconde
  openCost: 2, // une ouverture de dalle (en-tête + hiérarchie)
  batchCost: 1, // un lot de nœuds contigus = une requête Range
  pauseMs: 5500, // silence après un refus (429 ou 503) : le serveur refuse pendant 5 s
  prewarmKeep: 2, // jetons que le préchauffage laisse toujours au chargement
};

export function makeBucket({ burst = RATE.burst, perSec = RATE.perSec } = {}) {
  let tokens = burst, last = null, blockedUntil = -Infinity;
  const refill = (now) => {
    if (last == null) last = now;
    if (now > last) { tokens = Math.min(burst, tokens + ((now - last) / 1000) * perSec); last = now; }
  };
  return {
    // Prend n jetons : renvoie 0 si c'est fait, sinon le délai (ms) avant de réessayer — rien n'est alors pris
    take(n, now) {
      refill(now);
      if (now < blockedUntil) return Math.ceil(blockedUntil - now);
      n = Math.min(n, burst); // une demande plus grosse que la réserve ne doit pas attendre indéfiniment
      if (tokens >= n - 1e-9) { tokens -= n; return 0; }
      return Math.max(1, Math.ceil(((n - tokens) / perSec) * 1000));
    },
    // Rend n jetons (requête finalement servie par le cache)
    refund(n) { tokens = Math.min(burst, tokens + n); },
    // Débit forcé : le worker a fait plus de requêtes que prévu (reprise après une coupure) ; le solde peut devenir négatif
    spend(n) { tokens -= n; },
    // Refus du serveur : plus aucune requête pendant ms, puis reprise avec un seul jeton
    penalty(ms, now) {
      refill(now);
      blockedUntil = Math.max(blockedUntil, now + ms);
      tokens = Math.min(tokens, 1); last = blockedUntil;
    },
    level(now) { refill(now); return now < blockedUntil ? 0 : tokens; },
    blockedFor(now) { return Math.max(0, blockedUntil - now); },
  };
}

// Le seau de la page : loader.js et prewarm.js s'adressent au même serveur, ils puisent donc dans la même réserve
export const ignBucket = makeBucket();
