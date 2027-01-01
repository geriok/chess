// Der Coach: macht aus einem bewerteten Zug eine Lektion – Kommentar, messbare Folgen und
// die Fragen, die in genau dieser Stellung zum richtigen Zug geführt hätten.
import { Chess } from '../vendor/chessjs/chess.js';
import { PIECE, VALUE, evalText, moveWords, other } from './util.js';
import { exchange, exchangeAfter, material, passTurn, play } from './tactics.js';
import { ERRORS, bestIdea, explain, leftHanging, moveReasons } from './analysis.js';
import { MOTIFS } from './motifs.js';

const LINES = {
  brilliant: ['WAS?! Du opferst einfach, und es stimmt auch noch. Brillant!', 'Moment, das ist kein Patzer, das ist Kunst. Brillant!', 'Den Zug rahmen wir ein. Brillantes Opfer!'],
  great: ['Ouh, stark! Das war der einzige Zug, und du hast ihn gefunden.', 'Genau der. Alles andere wäre schiefgegangen.', 'Sehr sauber gesehen, das finden viele nicht.'],
  best: ['Bester Zug. Weiter so.', 'Perfekt, da gibt es nichts zu meckern.', 'Genau so spielt es auch die Engine.'],
  excellent: ['Sehr gut, praktisch perfekt.', 'Stark, das passt.'],
  good: ['Solide. Kann man so spielen.', 'Ordentlich, es gab etwas minimal Besseres.'],
  book: ['Eröffnungstheorie, passt.', 'Den Zug kennt das Lehrbuch.'],
  forced: ['Du hattest nur diesen einen Zug.'],
  inaccuracy: ['Hmm. Kein Drama, aber da ging mehr.', 'Naja, ein bisschen verschenkt.', 'Nicht schlimm, aber auch nicht das, was die Stellung wollte.'],
  miss: ['Neeein, da lag ein Geschenk!', 'Der Bot hat gepatzt, und du gehst dran vorbei!', 'Das war deine Chance, schau nochmal hin!'],
  mistake: ['Ouh, das war nicht gut.', 'Uff, der tut weh.', 'Autsch. Da kippt gerade etwas.'],
  blunder: ['OUH NEIN. Das war richtig schlecht.', 'Stopp, stopp, stopp! Was war das denn?', 'Autsch, das ist ein Patzer. Den schauen wir uns an.'],
};
const BY_MOTIF = {
  allowedMate: 'Halt, dein König! Das ist Matt.',
  badTrade: 'Das ist kein Tausch, das ist ein Geschenk!',
  hungPiece: 'Ouh, da steht die Figur einfach zum Mitnehmen.',
  ignoredThreat: 'Achtung, da war schon eine Figur von dir in Gefahr!',
  missedCapture: 'Da stand Material gratis herum. GRATIS!',
};

/** Kurzer Kommentar. seed sorgt für Abwechslung, bleibt aber für denselben Zug gleich. */
export function shout(cls, motif, seed = 0, { bill = null, mate = 0 } = {}) {
  if (['mistake', 'blunder', 'miss'].includes(cls)) {
    if (bill && bill.net <= -5 && bill.gave.includes('q') && !bill.got.includes('q')) return 'OH NEIN, DIE DAME!';
    if (motif === 'missedMate' && mate <= 3) return 'Du hattest MATT auf dem Brett!';
    if (BY_MOTIF[motif]) return BY_MOTIF[motif];
  }
  const pool = LINES[cls];
  return pool[seed % pool.length];
}

/** Was wechselt in dieser Zugfolge den Besitzer? Endet nie mitten in einem Schlagabtausch. */
export function ledger(fen, moves, me) {
  let end = Math.min(moves.length, 7);
  while (end > 0 && moves[end - 1].captured && exchange(moves[end - 1].after, moves[end - 1].to) > 0) end--;
  const line = moves.slice(0, end);
  const taken = (c) => line.filter((m) => m.captured && m.color === c).map((m) => m.captured);
  return { gave: taken(other(me)), got: taken(me), net: end ? material(line[end - 1].after, me) - material(fen, me) : 0 };
}
export const pieces = (types) => (types.length ? types.map((t) => `${PIECE[t].name} (${VALUE[t]})`).join(', ') : 'nichts');

const withPiece = (m) => `${m.piece === 'q' ? 'der' : 'dem'} ${PIECE[m.piece].akkName} von ${m.from}`;
const points = (n) => `${n} ${n === 1 ? 'Punkt' : 'Punkte'}`;
/** Lohnende Schlagzüge der Seite am Zug, je Ziel der beste, wertvollste zuerst. */
function goodCaptures(fen) {
  const best = new Map();
  for (const m of new Chess(fen).moves({ verbose: true })) {
    if (!m.captured) continue;
    const gain = exchangeAfter(m);
    if (gain >= 1 && gain > (best.get(m.to)?.gain ?? 0)) best.set(m.to, { m, gain });
  }
  return [...best.values()].sort((a, b) => b.gain - a.gain).slice(0, 3);
}

function threats(fen, me) {
  if (new Chess(fen).inCheck()) return 'Du stehst im Schach. Das musst du zuerst lösen.';
  const passed = passTurn(fen);
  const hits = passed ? goodCaptures(passed) : [];
  if (!hits.length) return 'Nichts, was er sofort mit Gewinn schlagen kann.';
  return hits.map(({ m }) => {
    const p = PIECE[m.captured];
    const guarded = new Chess(fen).attackers(m.to, me).length > 0;
    const why = !guarded ? 'ungedeckt'
      : VALUE[m.piece] < VALUE[m.captured] ? `gedeckt, aber der Angreifer ist weniger wert (${VALUE[m.piece]} gegen ${VALUE[m.captured]}). Decken reicht da nicht`
        : 'zu wenig gedeckt';
    return `${p.dein} ${p.name} auf ${m.to} ist mit ${withPiece(m)} angegriffen: ${why}.`;
  }).join(' ');
}

function captures(fen, best, isKey) {
  const list = goodCaptures(fen);
  const text = list.length
    ? `Mit Gewinn schlagen kannst du: ${list.map(({ m }) => `${PIECE[m.captured].akk} ${PIECE[m.captured].akkName} auf ${m.to} mit ${withPiece(m)}`).join('; ')}.`
    : 'Direkt gratis steht nichts herum.';
  return isKey && best && !list.some(({ m }) => m.to === best.to && m.from === best.from) ? `${text} Der Schlüsselzug war ${moveWords(best)}.` : text;
}

function landing(move) {
  const takers = new Chess(move.after).moves({ verbose: true }).filter((m) => m.captured && m.to === move.to);
  if (!takers.length) return `Auf ${move.to} kann dich niemand schlagen.`;
  const from = [...new Map(takers.map((m) => [m.from, m])).values()];
  const net = (move.captured ? VALUE[move.captured] : 0) - exchange(move.after, move.to);
  const who = `Auf ${move.to} schlägt er mit ${from.map(withPiece).join(' oder ')}.`;
  return net < 0 ? `${who} Unterm Strich verlierst du dabei ${points(-net)}.` : `${who} Das geht für dich auf.`;
}

/** Text zu leftHanging, aus deiner Sicht. */
export function hangingText({ taken, given }, own, winBefore) {
  const on = (m) => `${PIECE[m.captured].akkName} auf ${m.to}`;
  const parts = own
    ? [taken && `Du hättest ${PIECE[taken.captured].akk} ${on(taken)} gratis nehmen können.`, given && `${PIECE[given.captured].dein} ${PIECE[given.captured].name} auf ${given.to} steht zum Mitnehmen da.`]
    : [taken && `Der Bot lässt ${PIECE[taken.captured].deinen} ${on(taken)} stehen, obwohl er ${PIECE[taken.captured].ihn} gratis nehmen konnte.`, given && `Er lässt ${PIECE[given.captured].seinen === 'ihren' ? 'seine' : 'seinen'} ${on(given)} zum Mitnehmen stehen.`];
  const winning = winBefore > 50;
  const why = `Das ändert nur deshalb kaum etwas, weil ${own ? 'du' : 'er'} schon klar ${winning ? 'auf Gewinn' : 'auf Verlust'} ${own ? 'stehst' : 'steht'}. In einer offenen Partie wäre das meist ein grober Fehler.`;
  return [...parts.filter(Boolean), why].join(' ');
}

/** Welche der Fragen führt hier zum richtigen Zug? */
export function keyQuestion(motif, { fen, move, best, punish }) {
  if (['hungPiece', 'badTrade', 'hungPawn'].includes(motif)) return punish?.to === move.to ? 'landing' : 'reply';
  if (motif === 'ignoredThreat') return 'threat';
  if (motif === 'lostDefender') return 'guard';
  if (motif.startsWith('missed')) {
    if (best?.captured || /[+#]$/.test(best?.san ?? '')) return 'capture';
    const passed = passTurn(fen);
    return passed && goodCaptures(passed).some(({ m }) => m.to === best?.from || (best && exchange(best.after, m.to) < 1)) ? 'threat' : 'plan';
  }
  if (['positional', 'development', 'kingSafety', 'endgame'].includes(motif)) return 'plan';
  return 'reply';
}

/** Die Fragen in der Reihenfolge, in der man sie sich am Brett stellt, beantwortet für diese Stellung. */
export function thinking({ fen, move, before, after, motif, idea }) {
  const best = play(fen, before[0].pv.slice(0, 1)).moves[0];
  const reply = after[0];
  const punish = play(move.after, reply.pv.slice(0, 1)).moves[0];
  const key = keyQuestion(motif, { fen, move, best, punish });
  const answer = !punish ? 'Danach ist die Partie vorbei.' : bestIdea(move.after, punish, reply, play(move.after, reply.pv));
  const steps = [
    { id: 'threat', q: 'Was greift er gerade an?', a: threats(fen, move.color) },
    { id: 'capture', q: 'Was bringt mir Schach oder Schlagen?', a: captures(fen, best, key === 'capture') },
    key === 'guard' && { id: 'guard', q: 'Wen beschützt die Figur, die ich ziehen will?', a: `${PIECE[move.piece].dein} ${PIECE[move.piece].name} auf ${move.from} hat ${PIECE[punish.captured].deinen} ${PIECE[punish.captured].akkName} auf ${punish.to} beschützt.` },
    { id: 'landing', q: `Wer kann mich auf ${move.to} schlagen?`, a: landing(move) },
    { id: 'reply', q: 'Was ist seine stärkste Antwort?', a: answer },
    key === 'plan' && { id: 'plan', q: 'Wenn nichts brennt: Was verbessert meine Stellung?', a: [idea, ['development', 'kingSafety', 'endgame'].includes(motif) && MOTIFS[motif].tip].filter(Boolean).join(' ') },
  ].filter(Boolean);
  return steps.map((s) => ({ ...s, key: s.id === key }));
}

/** Ein Tipp: Zug, Gründe und die Frage, mit der man selbst darauf kommt. */
export function tip(fen, line) {
  const played = play(fen, line.pv);
  const move = played.moves[0];
  const reasons = moveReasons(fen, move, line, played).slice(0, 3);
  const key = keyQuestion('missedTactic', { fen, move, best: move });
  const step = {
    capture: { q: 'Was bringt mir Schach oder Schlagen?', a: captures(fen, move, false) },
    threat: { q: 'Was greift er gerade an?', a: threats(fen, move.color) },
    plan: { q: 'Nichts brennt. Was verbessert meine Stellung?', a: 'Such die Figur, die am wenigsten tut, oder einen Zug, der etwas droht.' },
  }[key];
  return { move, reasons, step, win: line.win };
}

/** Warum war ein guter Zug gut, und gab es noch etwas Besseres? */
function praise({ fen, move, before, after, isBest, loss }) {
  const reasons = moveReasons(fen, move, { ...after[0], mate: after[0].mate < 0 ? -after[0].mate : undefined }, { moves: [move, ...play(move.after, after[0].pv).moves] });
  const gap = before[1] ? before[0].win - before[1].win : 0;
  if (isBest && gap >= 10) reasons.unshift({ text: `war der einzige gute Zug: Der zweitbeste kostet ${Math.round(gap)} % Gewinnchance`, ahead: false });
  const best = play(fen, before[0].pv).moves[0];
  const alt = !isBest && loss >= 2 && best ? { move: best, idea: bestIdea(fen, best, before[0], play(fen, before[0].pv)) } : null;
  return { reasons: reasons.slice(0, 3), alt };
}

/**
 * Vollständige Lektion zu einem eigenen Zug.
 * @param p {fen, move, prev, before, after, cls, missed, phase, ply} before/after sind Engine-Linien aus Sicht der Seite am Zug
 */
export function lesson(p) {
  const { fen, move, before, after, cls, ply } = p;
  const me = move.color;
  const winBefore = before[0].win, winAfter = 100 - after[0].win;
  const isBest = before[0].pv[0] === move.from + move.to + (move.promotion ?? '');
  const impact = {
    before: winBefore, after: isBest ? winBefore : Math.min(winBefore, winAfter),
    evalBefore: evalText(before[0], 'w'), evalAfter: evalText(after[0], 'b'),
  };
  if (!ERRORS.includes(cls)) {
    const good = praise({ fen, move, before, after, isBest, loss: winBefore - winAfter });
    const left = leftHanging({ fen, move, cls, winBefore });
    return left
      ? { shout: winBefore > 50 ? 'Geht sich aus, aber nur, weil du so weit vorne bist!' : 'Rechnerisch egal. Zum Lernen nicht!', note: hangingText(left, true, winBefore), impact, error: false, reasons: [], alt: null }
      : { shout: shout(cls, null, ply), impact, error: false, ...good };
  }
  const { motif, text, idea } = explain(p);
  const played = ledger(fen, [move, ...play(move.after, after[0].pv).moves], me);
  const better = ledger(fen, play(fen, before[0].pv).moves, me);
  return {
    error: true, shout: shout(cls, motif, ply, { bill: played, mate: before[0].mate }), motif, text, idea, impact,
    best: play(fen, before[0].pv.slice(0, 1)).moves[0] ?? null,
    bill: played.net < better.net ? { played, better } : null,
    steps: thinking({ fen, move, before, after, motif, idea }),
  };
}
