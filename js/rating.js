// Stärkeschätzung: Ergebnis gegen den Bot plus Qualität der einzelnen Züge.
import { clamp } from './util.js';

export const START_SD = 350;
const MIN_SD = 65;
const DRIFT = 25;          // Unsicherheit, die pro Partie dazukommt – du veränderst dich ja
export const MOVE_SD = 1300;      // Streuung der Elo-Schätzung aus einem einzelnen Zug

// [mittlerer Verlust an Gewinnchance je Zug, Elo] – gemessen mit tools/calibrate.js, geglättet.
// Aufschlag von 20 %: So viel mehr findet die gründlichere Partieanalyse (tools/simulate.js).
export const LOSS_TABLE = [[1.1, 2300], [1.5, 2095], [2.9, 1800], [3.4, 1600], [5, 1330], [6.4, 1080], [10.75, 730], [15.7, 380], [19, 110]]
  .map(([loss, elo]) => [loss * 1.2, elo]);

export function qualityElo(avgLoss) {
  const t = LOSS_TABLE;
  if (avgLoss <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (avgLoss <= t[i][0]) {
      const f = (Math.log(avgLoss) - Math.log(t[i - 1][0])) / (Math.log(t[i][0]) - Math.log(t[i - 1][0]));
      return Math.round(t[i - 1][1] + f * (t[i][1] - t[i - 1][1]));
    }
  }
  return t.at(-1)[1];
}

export const expected = (own, opp) => 1 / (1 + 10 ** ((opp - own) / 400));

/** Bayes-Mischung aus bisherigem Rating und der Zugqualität (n offene Züge). */
export function blendQuality({ elo, sd }, avgLoss, n) {
  if (!n) return { elo, sd };
  const prior = 1 / sd ** 2;
  const obs = 1 / (MOVE_SD ** 2 / n + 150 ** 2); // 150: Restfehler der Umrechnung selbst
  return { elo: (elo * prior + qualityElo(avgLoss) * obs) / (prior + obs), sd: Math.sqrt(1 / (prior + obs)) };
}

/** Neues Rating nach einer gewerteten Partie. score: 1, 0.5 oder 0. */
export function updateRating(state, { score, oppElo, avgLoss, relevantMoves }) {
  const sd0 = Math.min(START_SD, Math.hypot(state.sd, DRIFT));
  // Glicko-Schritt für das Ergebnis
  const q = Math.log(10) / 400;
  const e = expected(state.elo, oppElo);
  const d2 = 1 / (q * q * e * (1 - e));
  const variance = 1 / (1 / sd0 ** 2 + 1 / d2);
  const afterResult = { elo: state.elo + q * variance * (score - e), sd: Math.sqrt(variance) };
  const next = blendQuality(afterResult, avgLoss, relevantMoves);
  return { elo: clamp(next.elo, 100, 3000), sd: Math.max(MIN_SD, next.sd) };
}

export const CHALLENGE = {
  close: { label: 'Knapp', margin: 60, hint: 'etwas stärker als du' },
  normal: { label: 'Fordernd', margin: 150, hint: 'klar stärker als du' },
  hard: { label: 'Hart', margin: 300, hint: 'deutlich überlegen' },
};

/**
 * Stärke des Bots für den nächsten Zug: deine aktuelle Schätzung (inklusive dieser Partie)
 * plus Vorsprung. Stehst du besser, legt er weiter zu.
 */
export function botTarget(state, { losses, playerWin = 50, challenge = 'normal', previous = null }) {
  const n = losses.length;
  const live = blendQuality(state, n ? losses.reduce((a, b) => a + b, 0) / n : 0, n);
  const pressure = clamp((playerWin - 55) / 40, 0, 1) * 100; // nur leicht: Gut spielen soll sich lohnen
  let elo = live.elo + CHALLENGE[challenge].margin + pressure;
  if (previous !== null) elo = clamp(elo, previous - 60, previous + 120);
  return Math.round(clamp(elo, 250, 3190));
}
