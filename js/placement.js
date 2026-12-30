// Einstufung: Testspiele gegen feste Gegner, danach eine gemeinsame Schätzung aus allen.
import { clamp } from './util.js';
import { MOVE_SD, expected, qualityElo } from './rating.js';

export const PLACEMENT_GAMES = 5;
const PRIOR_SD = 400;     // der selbst gewählte Startwert ist nur ein grober Hinweis
const QUALITY_ERROR = 200; // Restfehler der Umrechnung Zugqualität → Elo

/** Gegnerstärke für das nächste Testspiel: genau auf Augenhöhe sagt ein Ergebnis am meisten aus. */
export const placementOpponent = (elo) => Math.round(clamp(elo, 250, 2800));

/**
 * Wahrscheinlichstes Rating aus allen Testspielen zugleich. Die Reihenfolge spielt keine Rolle.
 * @param results [{score, oppElo, avgLoss, relevantMoves}]
 */
export function placementRating(start, results) {
  const moves = results.reduce((a, r) => a + r.relevantMoves, 0);
  const loss = moves ? results.reduce((a, r) => a + r.avgLoss * r.relevantMoves, 0) / moves : 0;
  const quality = moves ? qualityElo(loss) : 0;
  const qualityVar = moves ? MOVE_SD ** 2 / moves + QUALITY_ERROR ** 2 : Infinity;
  const grid = [];
  for (let elo = 100; elo <= 3000; elo += 10) {
    let log = -((elo - start) ** 2) / (2 * PRIOR_SD ** 2) - (elo - quality) ** 2 / (2 * qualityVar);
    for (const r of results) {
      const e = expected(elo, r.oppElo);
      log += r.score * Math.log(e) + (1 - r.score) * Math.log(1 - e);
    }
    grid.push([elo, log]);
  }
  const top = Math.max(...grid.map(([, l]) => l));
  let sum = 0, m = 0, v = 0;
  for (const g of grid) { g[1] = Math.exp(g[1] - top); sum += g[1]; m += g[0] * g[1]; }
  m /= sum;
  for (const [elo, w] of grid) v += w * (elo - m) ** 2;
  return { elo: m, sd: Math.sqrt(v / sum) };
}

/** Ausgewertete Testspiele der laufenden Einstufung. */
export const placementGames = (games, profile) =>
  games.filter((g) => profile?.placement && g.placement === profile.placement.id && g.review);

export const inPlacement = (profile) => Boolean(profile?.placement && !profile.placement.done);
export const newPlacement = () => ({ id: `e${Date.now()}`, done: false });
