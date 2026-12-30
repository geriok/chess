// Der Gegner. Unterhalb von FULL_ENGINE_ELO bewertet Stockfish alle legalen Züge und der
// Bot greift je nach Stärke mehr oder weniger oft daneben. Darüber übernimmt
// Stockfishs eigene Stärkebegrenzung (UCI_Elo).

import { focusWeights } from './weakness.js';

export const FULL_ENGINE_ELO = 1600;
export const BOT_DEPTH = 6;

// [Elo, Streuung] – gemessen mit tools/calibrate.js, verankert an Stockfishs UCI_Elo.
// Rund 17 Partien je Paarung, also grob ±100 Punkte genau.
export const CALIBRATION = [[110, 90], [380, 40], [730, 20], [1080, 11], [1350, 6], [1865, 3]];

export function spreadFor(elo) {
  const t = CALIBRATION;
  if (elo <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (elo <= t[i][0]) {
      const f = (elo - t[i - 1][0]) / (t[i][0] - t[i - 1][0]);
      return Math.exp(Math.log(t[i - 1][1]) * (1 - f) + Math.log(t[i][1]) * f);
    }
  }
  return t.at(-1)[1];
}

/** Bewertung in Bauerneinheiten, auf ±15 begrenzt; Matt zählt mehr, schnelles Matt am meisten. */
function pawns({ cp = 0, mate }) {
  if (mate !== undefined) return Math.sign(mate) * (30 - Math.min(10, Math.abs(mate)));
  return Math.max(-15, Math.min(15, cp / 100));
}

/**
 * Wählt einen Zug. Je grösser der Verlust an Gewinnchance, desto unwahrscheinlicher;
 * der flache Auslauf sorgt für gelegentliche echte Patzer wie bei Menschen.
 * @param lines alle Züge, bester zuerst
 * @param focus Zusatzgewichte je Zug aus deinem Schwächenprofil (weakness.js)
 * @param recapture Feld, auf dem gerade geschlagen wurde – Zurückschlagen "sieht" jeder
 */
export function pickMove(lines, spread, { recapture = null, rng = Math.random, focus = null } = {}) {
  const best = lines[0];
  const weights = lines.map((l, i) => {
    // Gewinnchance allein ist in entschiedenen Stellungen überall ~100 %. Der Materialanteil
    // sorgt dafür, dass der Bot dann trotzdem vorankommt und matt setzt.
    const loss = Math.max(0, best.win - l.win) + Math.max(0, pawns(best) - pawns(l));
    const w = (1 + (loss / spread) ** 2) ** -1.3 * (focus?.[i] ?? 1);
    return recapture && l.move.slice(2, 4) === recapture ? w * 3 : w;
  });
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lines.length; i++) if ((r -= weights[i]) <= 0) return lines[i].move;
  return lines[0].move;
}

export async function botMove(engine, fen, elo, { recapture, rng, signal, profile = null } = {}) {
  if (elo >= FULL_ENGINE_ELO) {
    const res = await engine.analyse(fen, { movetime: 250, elo, signal });
    if (!profile) return res.best;
    // Gibt es einen fast gleich guten Zug, der eine deiner Schwächen prüft?
    const { lines } = await engine.analyse(fen, { depth: 10, multipv: 5, signal });
    const focus = focusWeights(fen, lines, profile);
    const own = lines.findIndex((l) => l.move === res.best);
    const top = focus.indexOf(Math.max(...focus));
    return focus[top] >= 1.8 && focus[top] > (focus[own] ?? 1) ? lines[top].move : res.best;
  }
  const { lines } = await engine.analyse(fen, { depth: BOT_DEPTH, multipv: 256, signal });
  return pickMove(lines, spreadFor(elo), { recapture, rng, focus: profile && focusWeights(fen, lines, profile) });
}
