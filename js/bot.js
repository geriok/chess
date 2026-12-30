// Der Gegner. Unterhalb von FULL_ENGINE_ELO bewertet Stockfish alle legalen Züge und der
// Bot greift je nach Stärke mehr oder weniger oft daneben. Darüber übernimmt
// Stockfishs eigene Stärkebegrenzung (UCI_Elo).

import { Chess } from '../vendor/chessjs/chess.js';
import { exchangeAfter } from './tactics.js';
import { VALUE, other, uciToMove } from './util.js';
import { focusWeights } from './weakness.js';

export const FULL_ENGINE_ELO = 1600;
export const BOT_DEPTH = 6;

// [Elo, Streuung] – gemessen mit tools/calibrate.js, verankert an Stockfishs UCI_Elo.
// 631 Partien, zwischen 860 und 1640 auf etwa ±50 Punkte genau. Darunter geschätzt: Bei 90
// übersieht der Bot jedes Geschenk und spielt wie die erste Fassung (Elo 110).
export const CALIBRATION = [[110, 90], [860, 48], [1070, 33], [1180, 23], [1300, 16], [1440, 11], [1640, 7]];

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
 * Schlagabtausch auf sq, by schlägt zuerst. Zählt nur Angreifer und Verteidiger (keine Fesselungen),
 * dafür viel schneller als echte Züge zu erzeugen. Verändert chess und stellt es wieder her.
 */
function swap(chess, sq, by) {
  const target = chess.get(sq);
  const removed = [];
  const gains = [];
  let worth = VALUE[target.type], side = by;
  for (;;) {
    const from = chess.attackers(sq, side).sort((a, b) => VALUE[chess.get(a).type] - VALUE[chess.get(b).type])[0];
    if (!from) break;
    const piece = chess.get(from);
    // Der König darf nicht auf ein gedecktes Feld schlagen
    if (piece.type === 'k' && chess.attackers(sq, other(side)).length) break;
    gains.push(worth);
    worth = VALUE[piece.type];
    chess.remove(from); // öffnet Linien für dahinterstehende Figuren
    removed.push([from, piece]);
    side = other(side);
  }
  for (const [from, piece] of removed) chess.put(piece, from);
  return gains.reduceRight((rest, g) => Math.max(0, g - rest), 0);
}

/** Beste Schlagbilanz der Seite am Zug, auf einem einzelnen Feld ausgerechnet. */
function bestCapture(chess) {
  const by = chess.turn();
  let gain = 0;
  // Im Schach sind nur wenige Züge erlaubt, da zählt es genau
  if (chess.inCheck()) {
    for (const m of chess.moves({ verbose: true })) if (m.captured && VALUE[m.captured] > gain) gain = Math.max(gain, exchangeAfter(m));
    return gain;
  }
  const targets = chess.board().flat().filter((p) => p && p.color !== by && p.type !== 'k').sort((a, b) => VALUE[b.type] - VALUE[a.type]);
  for (const t of targets) {
    if (VALUE[t.type] <= gain) break;
    if (chess.isAttacked(t.square, by)) gain = Math.max(gain, swap(chess, t.square, by));
  }
  return gain;
}

/**
 * Wie viel Material verschenkt jeder Zug auf einen Blick: Figur eingestellt, Angriff übersehen
 * oder eine Gratis-Figur stehen gelassen? Tiefere Tricks zählen bewusst nicht dazu.
 * Echte Opfer sind kein Geschenk: Mehr als die Engine als Verlust sieht, wird nicht angerechnet.
 */
export function visibleGifts(fen, lines) {
  const raw = ({ cp = 0, mate }) => (mate === undefined ? cp / 100 : Math.sign(mate) * 99);
  const cost = lines.map((l) => raw(lines[0]) - raw(l));
  if (Math.max(...cost) < 1) return lines.map(() => 0);
  const chess = new Chess(fen);
  const balance = lines.map((l) => {
    const m = chess.move(uciToMove(l.move));
    const got = (m.captured ? VALUE[m.captured] : 0) + (m.promotion ? VALUE[m.promotion] - 1 : 0);
    const balance = got - bestCapture(chess);
    chess.undo();
    return balance;
  });
  const top = Math.max(...balance);
  return lines.map((_, i) => (cost[i] < 1 ? 0 : Math.min(top - balance[i], cost[i])));
}

/** Wie leicht übersieht der Bot ein sichtbares Geschenk? Anfänger oft, ab etwa 1000 kaum noch. */
const overlook = (gift, spread) => Math.min(1, (spread / 90) ** 2) ** Math.min(2, gift / 3);

/**
 * Wählt einen Zug. Je grösser der Verlust an Gewinnchance, desto unwahrscheinlicher;
 * der flache Auslauf sorgt für gelegentliche echte Patzer wie bei Menschen.
 * @param lines alle Züge, bester zuerst
 * @param gifts sichtbar verschenktes Material je Zug (visibleGifts); ohne Angabe zählt nur die Bewertung
 * @param focus Zusatzgewichte je Zug aus deinem Schwächenprofil (weakness.js)
 * @param recapture Feld, auf dem gerade geschlagen wurde – Zurückschlagen "sieht" jeder
 */
export function pickMove(lines, spread, { recapture = null, rng = Math.random, focus = null, gifts = null } = {}) {
  const best = lines[0];
  const weights = lines.map((l, i) => {
    // Gewinnchance allein ist in entschiedenen Stellungen überall ~100 %. Der Materialanteil
    // sorgt dafür, dass der Bot dann trotzdem vorankommt und matt setzt.
    const loss = Math.max(0, best.win - l.win) + Math.max(0, pawns(best) - pawns(l));
    const w = (1 + (loss / spread) ** 2) ** -1.3 * (focus?.[i] ?? 1) * (gifts ? overlook(gifts[i], spread) : 1);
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
  return pickMove(lines, spreadFor(elo), { recapture, rng, gifts: visibleGifts(fen, lines), focus: profile && focusWeights(fen, lines, profile) });
}
