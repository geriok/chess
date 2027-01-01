import { Chess } from '../vendor/chessjs/chess.js';
import { VALUE, PIECE, moveWords, posKey, uciToMove, mean, other } from './util.js';
import { play, passTurn, exchange, exchangeAfter, material, isFork, pinOrSkewer, isBackRankMate, phaseOf } from './tactics.js';
import { qualityElo } from './rating.js';

export const CLASSES = {
  brilliant:  { label: 'Brillant', glyph: '!!' },
  great:      { label: 'Grossartig', glyph: '!' },
  best:       { label: 'Bester Zug', glyph: '★' },
  excellent:  { label: 'Exzellent', glyph: '✓' },
  good:       { label: 'Gut', glyph: '·' },
  book:       { label: 'Buchzug', glyph: 'B' },
  forced:     { label: 'Erzwungen', glyph: '→' },
  decided:    { label: 'Schon entschieden', glyph: '·' }, // nur Anzeige, siehe leftHanging
  inaccuracy: { label: 'Ungenauigkeit', glyph: '?!' },
  miss:       { label: 'Chance verpasst', glyph: '×' },
  mistake:    { label: 'Fehler', glyph: '?' },
  blunder:    { label: 'Patzer', glyph: '??' },
};
export const ERRORS = ['inaccuracy', 'miss', 'mistake', 'blunder'];
export const SERIOUS = ['miss', 'mistake', 'blunder'];

export const accuracyOf = (loss) => Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));

/** Partie-Genauigkeit: Mittel aus arithmetischem und harmonischem Mittel (bestraft Patzer). */
export function accuracy(losses) {
  if (!losses.length) return null;
  const a = losses.map(accuracyOf);
  return (mean(a) + a.length / a.reduce((s, x) => s + 1 / Math.max(x, 5), 0)) / 2;
}

/** Zählt für die Stärkeschätzung nur Züge aus noch offenen Stellungen. */
export const relevant = (winBefore) => winBefore > 8 && winBefore < 92;

/** Stellungen einer Partie; Index i = Stellung vor Halbzug i. */
export function positions(ucis) {
  const chess = new Chess();
  const out = [{ fen: chess.fen(), move: null }];
  for (const u of ucis) {
    const move = chess.move(uciToMove(u));
    out.push({ fen: chess.fen(), move });
  }
  return out;
}

export function terminalLine(fen) {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return { mate: 0, win: 0, pv: [] };
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { cp: 0, win: 50, pv: [] };
  return null;
}

/** Lässt alle Stellungen von einem Pool aus Engines bewerten. */
export async function evaluate(engines, pos, { depth = 15, movetime = 900, signal, onProgress } = {}) {
  const evals = new Array(pos.length);
  let next = 0, done = 0;
  const run = async (engine) => {
    while (next < pos.length) {
      const i = next++;
      const end = terminalLine(pos[i].fen);
      if (end) evals[i] = [end];
      else {
        const res = await engine.analyse(pos[i].fen, { depth, movetime, multipv: 3, signal });
        evals[i] = res.lines.map(({ cp, mate, win, pv }) => ({ cp, mate, win, pv: pv.slice(0, 8) }));
      }
      onProgress?.(++done / pos.length);
    }
  };
  await Promise.all(engines.map(run));
  return evals;
}

/** Macht aus Bewertungen den vollständigen Partiebericht. */
export function review(game, evals, openings = {}) {
  const pos = positions(game.moves);
  const plies = [];
  let book = true, opening = null;

  for (let i = 0; i + 1 < pos.length; i++) {
    const { fen } = pos[i];
    const { move, fen: after } = pos[i + 1];
    const lines = evals[i];
    const winBefore = lines[0].win;
    const uci = game.moves[i];
    const isBest = lines[0].pv[0] === uci;
    const winAfter = 100 - evals[i + 1][0].win;
    const loss = isBest ? 0 : Math.max(0, winBefore - winAfter);

    const entry = openings[posKey(after)];
    if (entry === undefined) book = false;
    else if (entry && book) opening = entry;

    const prevLoss = plies.at(-1)?.loss ?? 0;
    const cls = classify({ fen, move, lines, isBest, loss, winBefore, winAfter, prevLoss, book });
    plies.push({ uci, san: move.san, color: move.color, piece: move.piece, loss, winBefore, winAfter, cls, phase: phaseOf(fen, i), time: game.times?.[i] ?? null });
  }

  for (const [i, p] of plies.entries()) {
    if (!ERRORS.includes(p.cls)) continue;
    Object.assign(p, explainPly(plies, evals, pos, i));
    const habits = [];
    if (SERIOUS.includes(p.cls)) {
      if (p.time !== null && p.time < 4) habits.push('fast');
      if (p.winBefore >= 75 && p.winAfter < 55) habits.push('thrownWin');
    }
    p.habits = habits;
  }

  const side = (color) => {
    const own = plies.filter((p) => p.color === color);
    const open = own.filter((p) => relevant(p.winBefore));
    const counts = {};
    for (const p of own) counts[p.cls] = (counts[p.cls] ?? 0) + 1;
    const phases = {};
    for (const ph of ['opening', 'middlegame', 'endgame']) phases[ph] = accuracy(own.filter((p) => p.phase === ph).map((p) => p.loss));
    return {
      accuracy: accuracy(own.map((p) => p.loss)),
      avgLoss: mean(open.map((p) => p.loss)),
      relevantMoves: open.length,
      elo: open.length >= 8 ? qualityElo(mean(open.map((p) => p.loss))) : null,
      counts, phases,
    };
  };
  return { plies, evals, opening, w: side('w'), b: side('b') };
}

function explainPly(plies, evals, pos, i) {
  // Stand vor dem letzten Gegnerzug: Wurde ein Geschenk nicht angenommen oder selbst etwas verdorben?
  const earlier = i > 0 ? 100 - plies[i - 1].winBefore : 50;
  return explain({ fen: pos[i].fen, move: pos[i + 1].move, prev: pos[i].move, before: evals[i], after: evals[i + 1], missed: plies[i].winAfter >= earlier - 5, phase: plies[i].phase, ply: i });
}

/** Alles, was der Coach zu Halbzug i braucht (coach.js). */
export function lessonInput(game, i) {
  const { plies, evals } = game.review;
  const pos = positions(game.moves.slice(0, i + 1));
  const earlier = i > 0 ? 100 - plies[i - 1].winBefore : 50;
  return { fen: pos[i].fen, move: pos[i + 1].move, prev: pos[i].move, before: evals[i], after: evals[i + 1], cls: plies[i].cls, missed: plies[i].winAfter >= earlier - 5, phase: plies[i].phase, ply: i };
}

/** Alles zum Anzeigen eines Fehlers. Texte werden frisch gebildet, damit alte Partien dieselbe Sprache sprechen. */
export function describe(game, i) {
  const { plies, evals } = game.review;
  const pos = positions(game.moves.slice(0, i + 1));
  const { text, idea } = explainPly(plies, evals, pos, i);
  return { text, idea, fen: pos[i].fen, move: pos[i + 1].move, best: play(pos[i].fen, evals[i][0].pv.slice(0, 1)).moves[0] ?? null };
}

export function classify({ fen, move, lines, isBest, loss, winBefore, winAfter, prevLoss, book }) {
  if (book && loss < 10) return 'book';
  if (new Chess(fen).moves().length === 1) return 'forced';
  if (loss >= 10) {
    if (prevLoss >= 10 && winAfter >= 40) return 'miss';
    return loss >= 20 ? 'blunder' : 'mistake';
  }
  if (loss >= 5) return 'inaccuracy';
  if (loss < 2 && winAfter >= 50 && winBefore < 97 && isSacrifice(fen, move)) return 'brilliant';
  if (isBest) {
    const second = lines[1];
    const recapture = move.captured && exchangeAfter(move) >= 2;
    if (second && winBefore - second.win >= 15 && winAfter >= 45 && !recapture) return 'great';
    return 'best';
  }
  return loss < 2 ? 'excellent' : 'good';
}

/**
 * In entschiedenen Stellungen kostet ein Geschenk kaum Gewinnchance und hiesse sonst „Exzellent“.
 * Liefert stattdessen, was gratis stehen blieb: taken = nicht genommen, given = selbst eingestellt.
 */
export function leftHanging({ fen, move, cls, winBefore }) {
  if (!['excellent', 'good'].includes(cls) || relevant(winBefore) || move.san.endsWith('#')) return null;
  const top = (f) => new Chess(f).moves({ verbose: true }).filter((m) => m.captured && VALUE[m.captured] >= 3)
    .map((m) => ({ m, gain: exchangeAfter(m) })).sort((a, b) => b.gain - a.gain)[0];
  const gain = (m) => (m.captured ? VALUE[m.captured] : 0) + (m.promotion ? VALUE[m.promotion] - 1 : 0);
  const got = gain(move);
  const free = top(fen), lost = top(move.after);
  const costs = (m, l = top(m.after)) => l && l.gain - gain(m) >= 3;
  const taken = free?.gain >= 3 && free.m.to !== move.to && free.gain > got ? free.m : null;
  // Eingestellt nur, wenn es einen Zug gab, der nichts verliert
  const given = costs(move, lost) && !new Chess(fen).moves({ verbose: true }).every((m) => costs(m)) ? lost.m : null;
  return taken || given ? { taken, given } : null;
}

/** Bietet der Zug mindestens eine Leichtfigur netto zum Schlagen an? */
function isSacrifice(fen, move) {
  if (move.piece === 'p' || move.piece === 'k') return false;
  const gained = move.captured ? VALUE[move.captured] : 0;
  return exchange(move.after, move.to) - gained >= 2;
}

const at = (type, sq) => `${PIECE[type].name} auf ${sq}`;
const atAkk = (type, sq) => `${PIECE[type].akkName} auf ${sq}`;
const list = (items) => items.map((t) => `${PIECE[t.type].akk} ${atAkk(t.type, t.square)}`).join(' und ');

/** Materialgewinn für color am Ende der Variante, gemessen an der letzten ruhigen Stellung. */
function swingOf(startFen, moves, color) {
  let end = moves.length;
  while (end > 0 && moves[end - 1].captured) end--;
  return end ? material(moves[end - 1].after, color) - material(startFen, color) : 0;
}

/** Findet das wichtigste Motiv eines Fehlers und formuliert es. */
export function explain({ fen, move, prev, before, after, missed, phase, ply }) {
  const me = move.color;
  const best = before[0];
  const reply = after[0];
  const bestPlay = play(fen, best.pv);
  const bestMove = bestPlay.moves[0];
  const replyPlay = play(move.after, reply.pv);
  const punish = replyPlay.moves[0];
  const result = (motif, text) => ({ motif, text, idea: bestIdea(fen, bestMove, best, bestPlay) });

  const allowed = () => {
    if (reply.mate > 0 && !(best.mate < 0)) {
      const back = isBackRankMate(replyPlay.chess);
      return result('allowedMate', `Danach setzt der Gegner in ${reply.mate} ${reply.mate === 1 ? 'Zug' : 'Zügen'} matt, beginnend mit ${moveWords(punish)}.${back ? ' Dein König hat auf der Grundreihe kein Fluchtfeld.' : ''}`);
    }
    if (!punish) return null;
    const gain = punish.captured ? exchangeAfter(punish) : 0;
    // Gleichwertiger Abtausch auf dem Zielfeld: Der Fehler liegt woanders
    const evenTrade = punish.to === move.to && move.captured && VALUE[move.captured] >= gain;
    if (gain >= 1 && !evenTrade) {
      const p = PIECE[punish.captured];
      if (punish.to === move.to && move.captured && VALUE[move.captured] - gain < 0) {
        return result('badTrade', `Du schlägst ${PIECE[move.captured].akk} ${PIECE[move.captured].akkName}, aber nach ${moveWords(punish)} verlierst du mehr, als du gewonnen hast.`);
      }
      if (gain >= 2 || VALUE[punish.captured] >= 3) {
        if (punish.to === move.to && !move.captured) return result('hungPiece', `${p.dein} ${p.name} steht auf ${move.to} ungenügend gedeckt. Der Gegner gewinnt ${p.ihn} mit ${moveWords(punish)}.`);
        const passed = passTurn(fen);
        const wasHanging = passed && exchange(passed, punish.to) >= 1;
        if (wasHanging) {
          const by = prev && new Chess(passed).attackers(punish.to, other(me)).includes(prev.to) ? ` nach ${moveWords(prev)}` : '';
          return result('ignoredThreat', `${p.dein} ${at(punish.captured, punish.to)} war${by} bereits angegriffen. Der Gegner nimmt ${p.ihn} mit ${moveWords(punish)}.`);
        }
        return result('lostDefender', `Durch ${moveWords(move)} verliert ${p.dein.toLowerCase()} ${at(punish.captured, punish.to)} ${p.seinen} Schutz. Der Gegner nutzt das mit ${moveWords(punish)}.`);
      }
      if (material(replyPlay.chess.fen(), me) < material(fen, me)) {
        return result('hungPawn', `Der Bauer auf ${punish.to} geht nach ${moveWords(punish)} verloren.`);
      }
    }
    const fork = isFork(punish);
    if (fork) return result('allowedFork', `${moveWords(punish)} greift gleichzeitig ${list(fork)} an.`);
    const pin = pinOrSkewer(punish);
    if (pin) return result('allowedPin', pin.kind === 'pin'
      ? `${moveWords(punish)} fesselt ${PIECE[pin.front.type].deinen} ${atAkk(pin.front.type, pin.front.square)}: Dahinter steht ${PIECE[pin.back.type].art} ${PIECE[pin.back.type].name}.`
      : `${moveWords(punish)} ist ein Spiess: Zieht ${PIECE[pin.front.type].art} ${PIECE[pin.front.type].name} weg, fällt ${PIECE[pin.back.type].art} ${at(pin.back.type, pin.back.square)}.`);
    if (-swingOf(fen, replyPlay.moves, me) >= 1) return result('deepTactic', `Der Gegner gewinnt Material: ${sanLine(replyPlay.moves.slice(0, 3))}.`);
    return null;
  };

  const chances = () => {
    if (best.mate > 0 && !(reply.mate <= 0)) return result('missedMate', `Du hattest Matt in ${best.mate}, beginnend mit ${moveWords(bestMove)}.`);
    if (!bestMove) return null;
    if (bestMove.captured && exchangeAfter(bestMove) >= 2) {
      const p = PIECE[bestMove.captured];
      return result('missedCapture', `${p.art === 'die' ? 'Die gegnerische' : 'Der gegnerische'} ${at(bestMove.captured, bestMove.to)} war mit Gewinn zu schlagen: ${moveWords(bestMove)}.`);
    }
    const fork = isFork(bestMove);
    if (fork) return result('missedFork', `${moveWords(bestMove)} hätte gleichzeitig ${list(fork)} angegriffen.`);
    const pin = pinOrSkewer(bestMove);
    if (pin) return result('missedPin', `${moveWords(bestMove)} hätte ${PIECE[pin.front.type].akk} ${atAkk(pin.front.type, pin.front.square)} ${pin.kind === 'pin' ? 'gefesselt' : 'aufgespiesst'}.`);
    if (swingOf(fen, bestPlay.moves, me) >= 1) return result('missedTactic', `So hättest du Material gewonnen: ${sanLine(bestPlay.moves.slice(0, 3))}.`);
    return null;
  };

  const found = missed ? chances() ?? allowed() : allowed() ?? chances();
  if (found) return found;

  const rights = fen.split(' ')[2];
  const mine = me === 'w' ? /[KQ]/ : /[kq]/;
  if (phase !== 'endgame') {
    if (bestMove && /^O-O/.test(bestMove.san)) return result('kingSafety', 'Die Rochade war hier der wichtigste Zug, dein König steht noch in der Mitte.');
    if (move.piece === 'k' && mine.test(rights) && !/^O-O/.test(move.san)) return result('kingSafety', 'Mit dem Königszug verlierst du das Recht zu rochieren.');
    const king = new Chess(fen).findPiece({ type: 'k', color: me })[0];
    const near = Math.abs(king.charCodeAt(0) - move.from.charCodeAt(0)) <= 1 && 'abcfgh'.includes(move.from[0]);
    if (move.piece === 'p' && near && !'de'.includes(king[0]) && king[1] === (me === 'w' ? '1' : '8')) {
      return result('kingSafety', `Der Bauernzug ${moveWords(move)} lockert den Schutz vor deinem König.`);
    }
  }
  if (phase === 'opening' && ply < 24) {
    const home = me === 'w' ? '1' : '8';
    const develops = bestMove && 'nb'.includes(bestMove.piece) && bestMove.from[1] === home;
    if (develops && !('nb'.includes(move.piece) && move.from[1] === home)) {
      return result('development', `${moveWords(move)} kostet Zeit. ${moveWords(bestMove)} bringt eine neue Figur ins Spiel.`);
    }
  }
  if (phase === 'endgame') return result('endgame', `Im Endspiel zählt jedes Tempo. ${bestMove ? `${moveWords(bestMove)} war genauer.` : ''}`);
  return result('positional', `Deine Stellung wird dadurch schlechter.${punish ? ` Am stärksten antwortet der Gegner mit ${moveWords(punish)}.` : ''}`);
}

export const sanLine = (moves) => moves.map(moveWords).join(', ');

const HOME = { n: 'bg', b: 'cf' };
/** Felder, auf die Linienfiguren und Springer von color ziehen können, je Standort. */
function reach(fen, color) {
  const own = fen.split(' ')[1] === color ? fen : passTurn(fen);
  const out = new Map();
  if (own) for (const m of new Chess(own).moves({ verbose: true })) if ('nbrq'.includes(m.piece)) out.set(m.from, (out.get(m.from) ?? 0) + 1);
  return own && out;
}
const filePawns = (chess, file) => '12345678'.split('').map((r) => chess.get(file + r)).filter((p) => p?.type === 'p');
function isPassed(chess, sq, color) {
  const dir = color === 'w' ? 1 : -1;
  for (const d of [-1, 0, 1]) {
    const file = String.fromCharCode(sq.charCodeAt(0) + d);
    for (let r = Number(sq[1]) + dir; r > 1 && r < 8; r += dir) {
      const p = file >= 'a' && file <= 'h' && chess.get(file + r);
      if (p && p.type === 'p' && p.color !== color) return false;
    }
  }
  return true;
}
const toCentre = (sq) => Math.max(Math.abs(sq.charCodeAt(0) - 100.5), Math.abs(Number(sq[1]) - 4.5));

/**
 * Was leistet dieser Zug konkret? Wichtigstes zuerst, als Satzteile („gewinnt …“).
 * ahead = verrät, was noch kommt (Drohung, Plan). Das zeigt das Spiel in gewerteten Partien nicht von selbst.
 */
export function moveReasons(fen, move, line, { moves = [] } = {}) {
  const me = move.color;
  const out = [];
  const add = (text, ahead = false) => out.push({ text, ahead });
  const checks = /[+#]$/.test(move.san);
  if (move.san.endsWith('#')) { add('setzt matt'); return out; }
  if (line?.mate > 0) add(`führt zu Matt in ${line.mate}`, true);
  const before = new Chess(fen), after = new Chess(move.after);
  if (before.inCheck()) add(move.piece === 'k' ? 'bringt den König aus dem Schach' : 'wehrt das Schach ab');
  if (move.promotion) add(`verwandelt den Bauern in ${move.promotion === 'q' ? 'eine Dame' : `einen ${PIECE[move.promotion].akkName}`}`);
  if (move.captured) {
    const gain = exchangeAfter(move), p = PIECE[move.captured];
    if (gain >= VALUE[move.captured]) add(`schlägt ${p.akk} ${p.akkName} auf ${move.to} gratis (+${VALUE[move.captured]})`);
    else if (gain >= 1) add(`gewinnt beim Schlagen auf ${move.to} Material (+${gain})`);
    else if (gain === 0) add(`tauscht auf ${move.to} gleichwertig ab`);
    else add(`opfert auf ${move.to} Material`);
  }
  const fork = isFork(move);
  if (fork) add(`greift ${list(fork)} zugleich an`, true);
  const pin = pinOrSkewer(move);
  if (pin) add(`${pin.kind === 'pin' ? 'fesselt' : 'spiesst'} ${PIECE[pin.front.type].akk} ${atAkk(pin.front.type, pin.front.square)}${pin.kind === 'pin' ? '' : ' auf'}`, true);
  if (/^O-O/.test(move.san)) add('bringt den König in Sicherheit und den Turm ins Spiel');

  const passed = passTurn(fen);
  if (passed) {
    const threats = new Chess(passed).moves({ verbose: true });
    if (threats.some((m) => m.san.endsWith('#')) && !after.moves().some((m) => m.endsWith('#'))) add('wehrt eine Mattdrohung ab');
    if (!move.captured && move.piece !== 'k' && exchange(passed, move.from) >= 2 && exchange(move.after, move.to) < 2) {
      add(`bringt ${PIECE[move.piece].akk} ${PIECE[move.piece].angegriffen} ${PIECE[move.piece].akkName} in Sicherheit`);
    }
    const saved = threats.find((m) => m.captured && VALUE[m.captured] >= 3 && m.to !== move.from && exchange(passed, m.to) >= 2 && exchange(move.after, m.to) < 2);
    if (saved) add(`schützt ${PIECE[saved.captured].akk} ${atAkk(saved.captured, saved.to)}`);
  }
  const next = checks ? null : passTurn(move.after);
  if (next && !fork && exchange(move.after, move.to) === 0) {
    const hits = new Chess(next).moves({ verbose: true }).filter((m) => m.captured && VALUE[m.captured] >= 3)
      .filter((m) => exchange(next, m.to) >= 2 && exchange(fen, m.to) < 2).sort((a, b) => VALUE[b.captured] - VALUE[a.captured]);
    if (hits.length) add(`droht, ${PIECE[hits[0].captured].akk} ${atAkk(hits[0].captured, hits[0].to)} zu schlagen`, true);
  }
  if (checks && !fork) add('gibt Schach');

  const home = me === 'w' ? '1' : '8';
  if (HOME[move.piece]?.includes(move.from[0]) && move.from[1] === home) add('entwickelt eine Figur');
  if (move.piece === 'p') {
    if (isPassed(after, move.to, me) && phaseOf(fen, 99) === 'endgame' && !move.promotion) add('bringt den Freibauern näher zur Umwandlung');
    else if ('de'.includes(move.to[0]) && '45'.includes(move.to[1]) && phaseOf(fen, 0) === 'opening') add('kämpft um das Zentrum');
  }
  if (move.piece === 'r' && move.from[0] !== move.to[0]) {
    const pawns = filePawns(after, move.to[0]);
    if (!pawns.length) add(`stellt den Turm auf die offene ${move.to[0]}-Linie`);
    else if (!pawns.some((p) => p.color === me)) add(`stellt den Turm auf die halboffene ${move.to[0]}-Linie`);
  }
  if (move.piece === 'k' && phaseOf(fen, 99) === 'endgame' && toCentre(move.to) < toCentre(move.from)) add('bringt den König näher ins Zentrum');
  if (out.length < 2 && !move.captured) {
    const a = reach(fen, me), b = reach(move.after, me);
    if (a && b) {
      const own = (b.get(move.to) ?? 0) - (a.get(move.from) ?? 0);
      if (a.has(move.from) && own >= 2) add(`gibt ${move.piece === 'q' ? 'der' : 'dem'} ${PIECE[move.piece].akkName} mehr Felder (${a.get(move.from)} → ${b.get(move.to)})`);
      const freed = [...b].filter(([sq]) => sq !== move.to && after.get(sq)?.type !== 'n').map(([sq, n]) => [sq, n - (a.get(sq) ?? 0)]).sort((x, y) => y[1] - x[1])[0];
      if (freed?.[1] >= 2) add(`macht Platz für ${PIECE[after.get(freed[0]).type].akk} ${atAkk(after.get(freed[0]).type, freed[0])}`);
    }
  }
  if (!out.length) {
    if (swingOf(fen, moves, me) >= 1) add(`gewinnt ein paar Züge später Material: ${sanLine(moves.slice(1, 3))}`, true);
    else if (moves[2]) add(`bereitet ${moveWords(moves[2])} vor`, true);
  }
  return out;
}

/** Kurze Begründung, warum der beste Zug gut ist. */
export function bestIdea(fen, move, line, played) {
  if (!move) return '';
  const reasons = moveReasons(fen, move, line, played).slice(0, 2).map((r) => r.text);
  return `${moveWords(move)} ${reasons.length ? reasons.join(' und ') : 'ist hier einfach am genauesten'}.`;
}
