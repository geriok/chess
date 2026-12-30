// Kleine, erklärbare Taktik-Erkennung auf Basis von chess.js. Dient nur dazu, einem von der
// Engine gefundenen Fehler einen Namen zu geben – ob ein Zug schlecht ist, entscheidet Stockfish.
import { Chess } from '../vendor/chessjs/chess.js';
import { VALUE, other, uciToMove } from './util.js';

const RAYS = {
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
};
RAYS.q = [...RAYS.b, ...RAYS.r];
const xy = (sq) => [sq.charCodeAt(0) - 97, Number(sq[1]) - 1];
const sqOf = (x, y) => (x < 0 || x > 7 || y < 0 || y > 7 ? null : String.fromCharCode(97 + x) + (y + 1));

export function play(fen, ucis) {
  const chess = new Chess(fen);
  const moves = [];
  for (const u of ucis) {
    try { moves.push(chess.move(uciToMove(u))); } catch { break; }
  }
  return { chess, moves };
}

/** Dieselbe Stellung mit der anderen Seite am Zug (oder null, wenn das illegal wäre). */
export function passTurn(fen) {
  const p = fen.split(' ');
  if (new Chess(fen).inCheck()) return null;
  p[1] = other(p[1]);
  p[3] = '-';
  try { return new Chess(p.join(' ')).fen(); } catch { return null; }
}

/** Abtausch-Bilanz: was gewinnt die Seite am Zug höchstens durch Schlagen auf sq? */
export function exchange(fen, sq) {
  const chess = new Chess(fen);
  const caps = chess.moves({ verbose: true }).filter((m) => m.to === sq && m.captured);
  if (!caps.length) return 0;
  caps.sort((a, b) => VALUE[a.piece] - VALUE[b.piece]);
  return Math.max(0, exchangeAfter(caps[0]));
}
export const exchangeAfter = (move) =>
  VALUE[move.captured] + (move.promotion ? VALUE[move.promotion] - 1 : 0) - exchange(move.after, move.to);

/** Materialbilanz aus Sicht von color. */
export function material(fen, color) {
  let sum = 0;
  for (const c of fen.split(' ')[0]) {
    const v = VALUE[c.toLowerCase()];
    if (v && v < 100) sum += (c === c.toUpperCase()) === (color === 'w') ? v : -v;
  }
  return sum;
}

/** Lohnende Ziele, die die Figur auf sq gleichzeitig angreift. */
export function targets(fen, sq) {
  const chess = new Chess(fen);
  const piece = chess.get(sq);
  if (!piece) return [];
  const out = [];
  for (const row of chess.board()) for (const t of row) {
    if (!t || t.color === piece.color || t.type === 'p') continue;
    if (!chess.attackers(t.square, piece.color).includes(sq)) continue;
    const defended = chess.attackers(t.square, t.color).length > 0;
    if (t.type === 'k' || VALUE[t.type] > VALUE[piece.type] || !defended) out.push(t);
  }
  return out;
}

export function isFork(move) {
  const hit = targets(move.after, move.to);
  if (hit.length < 2) return null;
  // Eine Gabel zählt nur, wenn die gabelnde Figur nicht einfach geschlagen werden kann.
  return exchange(move.after, move.to) > 0 ? null : hit;
}

/** Fesselung oder Spiess durch die Figur, die gerade gezogen hat. */
export function pinOrSkewer(move) {
  const rays = RAYS[move.piece];
  if (!rays || exchange(move.after, move.to) > 0) return null;
  const chess = new Chess(move.after);
  const [x, y] = xy(move.to);
  for (const [dx, dy] of rays) {
    let first = null;
    for (let i = 1; ; i++) {
      const sq = sqOf(x + dx * i, y + dy * i);
      if (!sq) break;
      const p = chess.get(sq);
      if (!p) continue;
      if (p.color === move.color) break;
      if (!first) { first = { ...p, square: sq }; continue; }
      const back = { ...p, square: sq };
      if (first.type === 'p' || back.type === 'p') break;
      if (VALUE[back.type] > VALUE[first.type] && VALUE[back.type] > VALUE[move.piece]) return { kind: 'pin', front: first, back };
      if (VALUE[first.type] > VALUE[back.type] && VALUE[first.type] > VALUE[move.piece]) return { kind: 'skewer', front: first, back };
      break;
    }
  }
  return null;
}

/** Grundreihenmatt? */
export function isBackRankMate(chess) {
  if (!chess.isCheckmate()) return false;
  const loser = chess.turn();
  const king = chess.findPiece({ type: 'k', color: loser })[0];
  const rank = loser === 'w' ? '1' : '8';
  if (king[1] !== rank) return false;
  const byHeavy = chess.attackers(king, other(loser)).some((s) => 'rq'.includes(chess.get(s).type) && s[1] === rank);
  const [x, y] = xy(king);
  const shield = [-1, 0, 1].map((d) => sqOf(x + d, y + (loser === 'w' ? 1 : -1))).filter(Boolean);
  return byHeavy && shield.some((s) => { const p = chess.get(s); return p && p.type === 'p' && p.color === loser; });
}

export function phaseOf(fen, ply) {
  const officers = (fen.split(' ')[0].match(/[nbrq]/gi) ?? []).length;
  if (officers <= 6) return 'endgame';
  return ply < 20 && officers >= 10 ? 'opening' : 'middlegame';
}
