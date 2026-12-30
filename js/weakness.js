// Macht aus deinen Partien ein Schwächenprofil. Der Bot bevorzugt damit unter ähnlich guten
// Zügen jene, die dich dort prüfen, wo du bisher Fehler machst.
import { Chess } from '../vendor/chessjs/chess.js';
import { exchange, isFork, passTurn, phaseOf, pinOrSkewer } from './tactics.js';
import { positions, SERIOUS } from './analysis.js';
import { errorSummary, phaseSummary } from './stats.js';
import { VALUE, posKey, uciToMove } from './util.js';

const RECENT = 20;      // nur die letzten Partien: alte Schwächen verschwinden, wenn du sie ablegst
const TOLERANCE = 4;    // so viel Gewinnchance darf ein gezielter Zug höchstens kosten
export const TARGETABLE = ['allowedFork', 'allowedPin', 'ignoredThreat', 'lostDefender', 'hungPiece', 'allowedMate', 'kingSafety', 'badTrade'];

export function weaknessProfile(games) {
  const recent = games.filter((g) => g.review).slice(-RECENT);
  const share = {};
  for (const m of errorSummary(recent).motifs) if (TARGETABLE.includes(m.key)) share[m.key] = m.share;
  const phases = phaseSummary(recent);
  const known = Object.values(phases).filter((p) => p.games >= 2);
  const endgame = known.length > 1 && phases.endgame.games >= 2 && phases.endgame.accuracy === Math.min(...known.map((p) => p.accuracy));

  // Eröffnungsstellungen, in denen du nach einem Bot-Zug danebengriffst. Die jüngste Partie zählt.
  const traps = {};
  for (const g of recent) {
    const pos = positions(g.moves.slice(0, 24));
    for (let i = 1; i < pos.length - 1; i++) {
      const p = g.review.plies[i];
      if (p.color !== g.color) continue;
      const key = posKey(pos[i - 1].fen);
      const line = (traps[key] ??= {});
      if (SERIOUS.includes(p.cls)) line[g.moves[i - 1]] = p.loss;
      else delete line[g.moves[i - 1]];
    }
  }
  return { share, endgame, traps };
}

/** Wichtigste Schwäche, auf die der Bot zielt (oder null). */
export const mainWeakness = ({ share }) => Object.entries(share).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

/** Welche Prüfungen stellt dieser Zug? */
export function tests(move) {
  const out = [];
  if (isFork(move)) out.push('allowedFork');
  if (pinOrSkewer(move)) out.push('allowedPin');
  if (exchange(move.after, move.to) === 0) {
    // Droht der Zug, im nächsten Zug Material zu gewinnen?
    const next = passTurn(move.after);
    const chess = next && new Chess(next);
    if (chess) {
      const hits = new Set(chess.moves({ verbose: true }).filter((m) => m.from === move.to && m.captured && VALUE[m.captured] >= 3).map((m) => m.to));
      if ([...hits].some((sq) => exchange(next, sq) >= 2)) out.push('ignoredThreat', 'lostDefender', 'hungPiece');
      if (chess.moves().some((m) => m.endsWith('#'))) out.push('allowedMate', 'kingSafety');
    }
    if (move.san.includes('+')) out.push('kingSafety');
  }
  if (move.captured && VALUE[move.captured] >= 3) out.push('badTrade');
  return out;
}

/** Gewichte je Zug: 1 = neutral, höher = trifft eine deiner Schwächen. */
export function focusWeights(fen, lines, profile) {
  const trap = profile.traps[posKey(fen)] ?? {};
  return lines.map((l) => {
    if (lines[0].win - l.win > TOLERANCE) return 1;
    let weight = trap[l.move] ? 6 : 1;
    const move = new Chess(fen).move(uciToMove(l.move));
    const hit = Math.max(0, ...tests(move).map((t) => profile.share[t] ?? 0));
    weight *= 1 + 8 * Math.min(hit, 0.5);
    if (profile.endgame && 'qrbn'.includes(move.captured ?? '-') && phaseOf(fen, 30) !== 'endgame') weight *= 1.8;
    return weight;
  });
}
