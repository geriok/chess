import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../vendor/chessjs/chess.js';
import { parseInfo, winPct } from '../js/engine.js';
import { exchange, isBackRankMate, isFork, phaseOf, pinOrSkewer } from '../js/tactics.js';
import { accuracy, explain } from '../js/analysis.js';
import { botTarget, qualityElo, updateRating } from '../js/rating.js';
import { pickMove, spreadFor, visibleGifts } from '../js/bot.js';
import { errorSummary, schedule, trainingItems } from '../js/stats.js';
import { focusWeights, mainWeakness, tests, weaknessProfile } from '../js/weakness.js';
import { placementRating } from '../js/placement.js';
import { OVERVIEW, changes, fileName, idOf, stateFile } from '../js/repofiles.js';
import { check, merge } from '../js/merge.js';
import { addHelp, countHelp, helpAt, undoHelp } from '../js/help.js';
import { MOTIFS } from '../js/motifs.js';
import { hangingText, lesson, tip } from '../js/coach.js';
import { leftHanging, moveReasons } from '../js/analysis.js';
import { evalText } from '../js/util.js';

test('UCI-Zeilen werden gelesen, Schranken ignoriert', () => {
  const l = parseInfo('info depth 8 seldepth 16 multipv 2 score cp -65 nodes 1 nps 1 hashfull 4 time 3 pv c2c3 g8f6');
  assert.deepEqual([l.depth, l.multipv, l.line.cp, l.line.pv], [8, 2, -65, ['c2c3', 'g8f6']]);
  assert.equal(parseInfo('info depth 8 seldepth 9 multipv 1 score cp 5 lowerbound nodes 1 pv e2e4'), null);
  assert.equal(winPct({ mate: 3 }), 100);
  assert.equal(winPct({ mate: -1 }), 0);
  assert.equal(winPct({ cp: 0 }), 50);
});

test('Abtausch-Bilanz', () => {
  assert.equal(exchange('4k3/8/8/3q4/8/4N3/8/4K3 w - - 0 1', 'd5'), 9);
  assert.equal(exchange('4k3/8/4p3/3p4/8/4N3/8/4K3 w - - 0 1', 'd5'), 0); // Bauer gedeckt
});

test('Gabel, Spiess, Fesselung, Grundreihenmatt', () => {
  const mv = (fen, san) => { const c = new Chess(fen); return c.move(san); };
  assert.equal(isFork(mv('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'Nc7+')).length, 2);
  assert.equal(isFork(mv('4k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'Nc7+')), null);
  assert.equal(pinOrSkewer(mv('4k3/8/2n5/8/8/8/4B3/4K3 w - - 0 1', 'Bb5')).kind, 'pin');
  assert.equal(pinOrSkewer(mv('4q3/8/4k3/8/8/8/8/R6K w - - 0 1', 'Re1+')).kind, 'skewer');
  const c = new Chess('6k1/5ppp/8/8/8/8/8/R6K w - - 0 1'); c.move('Ra8#');
  assert.equal(isBackRankMate(c), true);
  assert.equal(phaseOf('4k3/8/8/8/8/8/8/R6K w - - 0 1', 80), 'endgame');
});

test('Fehler werden richtig benannt', () => {
  const name = (fen, san, best, reply, extra = {}) => {
    const c = new Chess(fen); const move = c.move(san);
    return explain({ fen, move, prev: null, before: [best], after: [reply], missed: false, phase: 'middlegame', ply: 30, ...extra });
  };
  const hung = name('4k3/8/4p3/8/8/2N5/PP6/4K3 w - - 0 1', 'Nd5', { cp: 300, win: 75, pv: ['c3e4'] }, { cp: 0, win: 50, pv: ['e6d5'] });
  assert.equal(hung.motif, 'hungPiece');
  assert.match(hung.text, /Springer steht auf d5/);
  const mate = name('6k1/5ppp/8/8/8/8/r4PPP/1R4K1 w - - 0 1', 'Rd1', { cp: 0, win: 50, pv: ['h2h3'] }, { mate: 1, win: 100, pv: ['a2a1'] });
  assert.equal(mate.motif, 'allowedMate');
  const missed = name('6k1/5ppp/8/8/8/8/5PPP/1R4K1 w - - 0 1', 'h3', { mate: 1, win: 100, pv: ['b1b8'] }, { cp: -500, win: 14, pv: ['g7g6'] }, { missed: true });
  assert.equal(missed.motif, 'missedMate');
  for (const r of [hung, mate, missed]) assert.ok(MOTIFS[r.motif] && r.idea);
});

test('Genauigkeit und Rating reagieren in die richtige Richtung', () => {
  assert.ok(accuracy([0, 0, 0]) > 99);
  assert.ok(accuracy([0, 40, 0]) < accuracy([0, 5, 0]));
  assert.ok(qualityElo(2) > qualityElo(6) && qualityElo(6) > qualityElo(15));
  const s = { elo: 1000, sd: 200 }, g = { oppElo: 1150, avgLoss: 7, relevantMoves: 0 };
  assert.ok(updateRating(s, { ...g, score: 1 }).elo > 1000);
  assert.ok(updateRating(s, { ...g, score: 0 }).elo < 1000);
  assert.ok(updateRating(s, { ...g, score: 0 }).sd < 201);
});

test('Der Bot bleibt über dir und zieht mit', () => {
  const s = { elo: 1000, sd: 150 };
  const start = botTarget(s, { losses: [] });
  assert.equal(start, 1150);
  assert.ok(botTarget(s, { losses: Array(20).fill(0.5) }) > start);
  assert.ok(botTarget(s, { losses: Array(20).fill(25) }) < start);
  assert.ok(botTarget(s, { losses: [], playerWin: 90 }) > start);
  assert.ok(botTarget(s, { losses: [], playerWin: 99, previous: 1150 }) <= 1270);
  for (let e = 250; e < 1600; e += 50) assert.ok(spreadFor(e) >= spreadFor(e + 50));
});

test('Zugwahl: stark spielt fast immer den besten Zug, schwach streut', () => {
  const lines = [{ move: 'a2a3', win: 60 }, { move: 'b2b3', win: 45 }, { move: 'c2c3', win: 10 }];
  const rate = (spread) => { let n = 0; for (let i = 0; i < 4000; i++) n += pickMove(lines, spread) === 'a2a3'; return n / 4000; };
  assert.ok(rate(1) > 0.97);
  assert.ok(rate(60) < 0.5);
});

test('Fehlerstatistik und Trainingsplan', () => {
  const ply = (o) => ({ san: 'Nf3', uci: 'g1f3', loss: 0, cls: 'best', color: 'w', ...o });
  const game = { id: 'a', date: 1, color: 'w', review: { plies: [ply({ loss: 30, cls: 'blunder', motif: 'hungPiece', habits: ['fast'] }), ply({ color: 'b', loss: 50, cls: 'blunder', motif: 'allowedMate' }), ply({ loss: 10, cls: 'mistake', motif: 'allowedFork' })] } };
  const sum = errorSummary([game]);
  assert.deepEqual(sum.motifs.map((m) => m.key), ['hungPiece', 'allowedFork']);
  assert.equal(sum.motifs[0].share, 0.75);
  assert.equal(sum.habits[0].key, 'fast');
  assert.equal(trainingItems([game]).length, 2);
  assert.equal(trainingItems([game], {}, 'allowedFork').length, 1);
  const s1 = schedule(undefined, true, 0), s2 = schedule(s1, true, 0);
  assert.ok(s2.due > s1.due && s1.box === 1);
  assert.equal(schedule(s2, false, 0).box, 0);
});

test('Der Bot zielt auf deine Schwächen und lässt gelöste Fallen fallen', () => {
  const plies = (cls) => [
    { san: 'e4', uci: 'e2e4', color: 'w', cls: 'book', loss: 0 }, { san: 'e5', uci: 'e7e5', color: 'b', cls: 'book', loss: 0 },
    { san: 'Ke2', uci: 'e1e2', color: 'w', cls, loss: cls === 'blunder' ? 25 : 0, motif: 'allowedFork', habits: [] }];
  const side = { accuracy: 50, phases: {} };
  const game = (cls) => ({ id: cls, date: 1, color: 'w', moves: ['e2e4', 'e7e5', 'e1e2', 'g8f6'], review: { plies: [...plies(cls), { san: 'Nf6', uci: 'g8f6', color: 'b', cls: 'best', loss: 0 }], w: side, b: side } });
  const after = new Chess(); after.move('e4');
  const lines = [{ move: 'c7c5', win: 48 }, { move: 'e7e5', win: 47 }];
  const weak = weaknessProfile([game('blunder')]);
  assert.equal(mainWeakness(weak), 'allowedFork');
  const w = focusWeights(after.fen(), lines, weak);
  assert.ok(w[1] > w[0]);
  assert.deepEqual(focusWeights(after.fen(), lines, weaknessProfile([game('blunder'), game('best')])), [1, 1]);
  // Gabelzug wird bevorzugt, aber nie auf Kosten der Stellung
  const fork = 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1';
  assert.ok(focusWeights(fork, [{ move: 'e1e2', win: 80 }, { move: 'd5c7', win: 79 }], weak)[1] > 1);
  assert.equal(focusWeights(fork, [{ move: 'e1e2', win: 80 }, { move: 'd5c7', win: 60 }], weak)[1], 1);
  assert.ok(tests(new Chess(fork).move('Nc7+')).includes('allowedFork'));
});

test('Einstufung findet das Rating trotz falschem Startwert', () => {
  const g = (score, oppElo, avgLoss) => ({ score, oppElo, avgLoss, relevantMoves: 25 });
  const strong = [g(1, 800, 3.4), g(1, 1200, 3.4), g(0.5, 1600, 3.4), g(0, 1750, 3.4), g(1, 1500, 3.4)];
  const weak = [g(0, 800, 14), g(0, 550, 14), g(1, 380, 14), g(0, 500, 14), g(0.5, 400, 14)];
  const a = placementRating(800, strong), b = placementRating(800, weak);
  assert.ok(a.elo > 1400 && a.elo < 1750, a.elo);
  assert.ok(b.elo > 350 && b.elo < 650, b.elo);
  assert.ok(a.sd < 160 && b.sd < 160);
  assert.ok(Math.abs(placementRating(800, [...strong].reverse()).elo - a.elo) < 1e-6);
  assert.ok(placementRating(800, strong.slice(0, 1)).sd > a.sd);
});

test('Zusammenführen verliert keine Partien und holt gelöschte nicht zurück', () => {
  const A = { meta: { profile: { elo: 900, updated: 1 }, training: { x: { box: 1, at: 1 } }, deleted: ['weg'] }, games: [{ id: 'a', date: 1 }] };
  const B = { meta: { profile: { elo: 1000, updated: 2 }, training: { x: { box: 2, at: 2 }, y: { box: 1, at: 1 } } }, games: [{ id: 'a', date: 1, review: {} }, { id: 'b', date: 0 }, { id: 'weg', date: 3 }] };
  const m = merge(A, B);
  assert.deepEqual(m.games.map((g) => g.id), ['b', 'a']);
  assert.ok(m.games[1].review);
  assert.equal(m.meta.profile.elo, 1000);
  assert.deepEqual([m.meta.training.x.box, m.meta.training.y.box], [2, 1]);
  assert.deepEqual(merge(m, m), m);
  const fresh = { meta: { profile: { elo: 800, updated: 9 } }, games: [] };
  assert.equal(merge(fresh, B).meta.profile.elo, 1000);
  assert.equal(merge(B, fresh).meta.profile.elo, 1000);
  assert.throws(() => check({ foo: 1 }));
});

test('Repo-Aufbau: eine Datei je Partie, nur Änderungen, nichts Fremdes', () => {
  const g = (id, more = {}) => ({ id, date: new Date(2026, 11, 30, 10, 51).getTime(), color: 'w', score: 1, reason: 'Schachmatt', moves: [], bots: [800], review: { w: { accuracy: 90 } }, ...more });
  assert.equal(fileName(g('g1')), 'daten/partien/2026-12-30_10-51_weiss_sieg_g1.json');
  assert.equal(idOf(fileName(g('g1'))), 'g1');
  assert.equal(idOf('js/app.js'), null);
  const data = { meta: { profile: { elo: 1 }, deleted: ['g3'] }, games: [g('g1'), g('g2'), g('offen', { review: undefined })] };
  const tree = new Map([['js/app.js', 'x'], ['daten/partien/2026-12-30_09-51_weiss_sieg_g1.json', 'x'], ['daten/partien/a_g3.json', 'x'], ['daten/partien/a_fremd.json', 'x'], [OVERVIEW, 'x'], ['schach.json', 'x']]);
  const c = changes(data, tree, null);
  assert.deepEqual(c.map((e) => [e.path, e.sha === null]), [['daten/partien/a_g3.json', true], [fileName(g('g2')), false], ['schach.json', true], [OVERVIEW, false], ['daten/stand.json', false]]);
  const after = new Map([['daten/partien/x_g1.json', 'x'], [fileName(g('g2')), 'x'], [OVERVIEW, 'x']]);
  assert.deepEqual(changes(data, after, stateFile(data)), []);
});

test('Coach: Folgen messen und die richtige Frage hervorheben', () => {
  const learn = (fen, san, before, after, extra = {}) => {
    const move = new Chess(fen).move(san);
    return lesson({ fen, move, prev: null, before: [before], after: [after], cls: 'blunder', missed: false, phase: 'middlegame', ply: 30, ...extra });
  };
  const key = (l) => l.steps.find((s) => s.key)?.id;
  // Dame auf ein gedecktes Feld gestellt
  const queen = learn('4k2r/8/8/8/6Q1/8/8/4K3 w - - 0 1', 'Qh5+', { cp: 600, win: 90, pv: ['e1e2'] }, { cp: 900, win: 97, pv: ['h8h5'] });
  assert.deepEqual([queen.bill.played.gave, queen.bill.played.net, queen.bill.better.net], [['q'], -9, 0]);
  assert.equal(key(queen), 'landing');
  assert.match(queen.shout, /DAME/);
  assert.deepEqual([queen.impact.before, queen.impact.after, queen.impact.evalAfter], [90, 3, '−9.0']);
  // Gedeckt, aber vom Bauern angegriffen: Decken reicht nicht
  const guard = learn('4k3/8/8/4p3/3N4/8/8/3QK3 w - - 0 1', 'Qd3', { cp: 500, win: 86, pv: ['d4f3'] }, { cp: -300, win: 25, pv: ['e5d4', 'd3d4'] });
  assert.equal(guard.motif, 'ignoredThreat');
  assert.equal(key(guard), 'threat');
  assert.match(guard.steps[0].a, /Decken reicht da nicht/);
  // Gute Züge bekommen nur einen Kommentar
  const good = learn('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', 'Ra8+', { cp: 500, win: 86, pv: ['a1a8'] }, { cp: -500, win: 14, pv: ['e8e7'] }, { cls: 'best' });
  assert.deepEqual([good.error, good.impact.before === good.impact.after], [false, true]);
  assert.equal(evalText({ cp: 2 }, 'b'), '0.0');
});

test('Der Bot verschenkt selten sichtbar, Opfer und tiefe Fehler bleiben möglich', () => {
  // Weiss: Dame d1 steht im Angriff des Läufers; Qd8 stellt sie ein, Kf1 ist harmlos
  const fen = '3rk3/8/8/8/8/8/3Q4/4K3 w - - 0 1';
  const lines = [{ move: 'd2d8', cp: 900, win: 96 }, { move: 'd2e2', cp: 300, win: 75 }, { move: 'd2d7', cp: -500, win: 14 }, { move: 'e1f1', cp: -500, win: 14 }];
  const gifts = visibleGifts(fen, lines);
  assert.equal(gifts[0], 0);
  assert.ok(gifts[2] >= 9 && gifts[3] >= 9);
  // Sieht die Engine keinen Verlust, ist es ein Opfer und kein Geschenk
  assert.equal(visibleGifts(fen, [{ move: 'd2d7', cp: 500, win: 86 }, { move: 'd2d8', cp: 450, win: 84 }])[0], 0);
  const rate = (spread, g) => { let n = 0; for (let i = 0; i < 8000; i++) n += ['d2d7', 'e1f1'].includes(pickMove(lines, spread, { gifts: g })); return n / 8000; };
  assert.ok(rate(20, gifts) < rate(20, null) / 3);
  assert.ok(rate(90, gifts) > 0.2); // Anfänger verschenken weiterhin
});

test('Gratis stehen gelassene Figuren heissen nicht „Exzellent“', () => {
  const fen = 'rn1qk2r/p2p1ppp/Bpp1p3/3NP3/8/8/PPP2PPP/R1BQK1NR b KQkq - 0 7';
  const move = new Chess(fen).move('h6');
  const left = leftHanging({ fen, move, cls: 'excellent', winBefore: 5 });
  assert.ok(left.taken);
  assert.match(hangingText(left, false, 5), /gratis/);
  assert.equal(leftHanging({ fen, move, cls: 'excellent', winBefore: 50 }), null);
  assert.equal(leftHanging({ fen, move, cls: 'best', winBefore: 5 }), null);
});

test('Hilfen werden je Zug festgehalten', () => {
  let help = addHelp(undefined, { ply: 4, type: 'tip', uci: 'g1f3' });
  help = addHelp(help, { ply: 4, type: 'tip', uci: 'g1f3' }); // zweimal gedrückt zählt einmal
  help = addHelp(help, { ply: 6, type: 'tip', uci: 'f1c4' });
  help = addHelp(undoHelp(help, 4), { ply: 4, type: 'takeback', uci: 'b1c3' });
  assert.deepEqual(countHelp(help), { tip: 2, takeback: 1 });
  assert.deepEqual(helpAt({ help }, 4).map((h) => h.type), ['tip', 'takeback']);
  assert.deepEqual(helpAt({ help }, 6), []);
  assert.deepEqual(helpAt({}, 4), []);
});

test('Gleichwertiger Abtausch gilt nicht als weggezogener Schutz', () => {
  const fen = '4k3/3n4/8/1B6/8/8/8/4K3 w - - 0 1';
  const r = explain({ fen, move: new Chess(fen).move('Bxd7+'), prev: null, before: [{ cp: 300, win: 75, pv: ['e1d2'] }], after: [{ cp: 0, win: 50, pv: ['e8d7'] }], missed: false, phase: 'middlegame', ply: 30 });
  assert.ok(!['lostDefender', 'badTrade', 'hungPiece'].includes(r.motif));
});

test('Gute Züge und Tipps bekommen konkrete Gründe', () => {
  const why = (fen, san) => moveReasons(fen, new Chess(fen).move(san), null).map((r) => r.text).join('|');
  assert.match(why('4k3/8/8/3n4/8/4N3/8/4K3 w - - 0 1', 'Nxd5'), /schlägt den Springer auf d5 gratis \(\+3\)/);
  assert.match(why('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'Nc7+'), /zugleich an/);
  assert.match(why('4k3/8/8/4p3/3N4/8/8/4K3 w - - 0 1', 'Nf3'), /angegriffenen Springer in Sicherheit/);
  assert.match(why('4k3/p7/8/8/8/8/P7/R3K3 w - - 0 1', 'Rd1'), /offene d-Linie/);
  assert.doesNotMatch(why('4k3/8/8/8/8/8/8/3NK3 w - - 0 1', 'Ne3'), /entwickelt/); // d1 ist kein Startfeld
  const t = tip('4k2r/8/8/5n2/6Q1/8/8/4K3 w - - 0 1', { cp: 900, win: 96, pv: ['g4f5'] });
  assert.match(t.step.q, /Schlagen/);
  // Drohungen verrät das Spiel in gewerteten Partien nicht von selbst
  const r = moveReasons('4k3/8/2n5/8/8/8/4B3/4K3 w - - 0 1', new Chess('4k3/8/2n5/8/8/8/4B3/4K3 w - - 0 1').move('Bb5'), null);
  assert.ok(r.some((x) => x.ahead && /fesselt/.test(x.text)));
});
