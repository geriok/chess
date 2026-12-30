// Kalibriert den Bot: verschiedene Streuungen spielen gegeneinander und gegen Stockfishs
// UCI_Elo-Stufen. Daraus werden Elo-Werte und der typische Verlust an Gewinnchance je Zug
// geschätzt. Aufruf: node tools/calibrate.js [Minuten]
import { Chess } from '../vendor/chessjs/chess.js';
import { nodeEngine } from './node-engine.js';
import { pickMove, BOT_DEPTH } from '../js/bot.js';

const deadline = Date.now() + Number(process.argv[2] ?? 6) * 60_000;
const GAMES = 200;
const spreads = [0.6, 1.5, 3, 6, 11, 20, 40, 90];
const anchors = [1320, 1600, 1900, 2300];
const players = [...spreads.map((s) => ({ s })), ...anchors.map((a) => ({ a }))];
const n = spreads.length;
const pairs = [];
for (let i = 0; i + 1 < n; i++) pairs.push([i, i + 1]);
pairs.push([0, n], [0, n + 1], [1, n], [1, n + 1], [2, n], [3, n], [n + 1, n + 2], [n + 2, n + 3]);
const jobs = [];
for (let g = 0; g < GAMES; g++) for (const [a, b] of pairs) jobs.push(g % 2 ? [a, b, g] : [b, a, g]);

const score = players.map(() => players.map(() => [0, 0]));
const loss = players.map(() => [0, 0]);

async function choose(engine, chess, p, recapture) {
  const fen = chess.fen();
  if (p.a) {
    const res = await engine.analyse(fen, { movetime: 60, elo: p.a });
    return { move: res.best, win: null };
  }
  const { lines } = await engine.analyse(fen, { depth: BOT_DEPTH, multipv: 256 });
  return { move: pickMove(lines, p.s, { recapture }), win: lines[0].win };
}

async function worker() {
  const engine = nodeEngine();
  while (jobs.length && Date.now() < deadline) {
    const [w, b, g] = jobs.shift();
    const chess = new Chess();
    await engine.newGame();
    const measure = g % 3 === 0;
    let recapture = null, before = null, win = 50, decided = 0;
    const strong = [w, b].every((i) => players[i].a || players[i].s <= 11);
    // zufällige erste Züge für Abwechslung
    for (let i = 0; i < 2; i++) { const m = chess.moves(); chess.move(m[Math.floor(Math.random() * m.length)]); }
    while (!chess.isGameOver() && chess.history().length < 160) {
      const side = chess.turn() === 'w' ? w : b;
      if (measure) before ??= (await engine.analyse(chess.fen(), { depth: 11 })).lines[0].win;
      const pick = await choose(engine, chess, players[side], recapture);
      // Klar entschiedene Partien zwischen stärkeren Spielern nicht zu Ende schieben
      if (pick.win !== null) decided = pick.win > 98 || pick.win < 2 ? decided + 1 : 0;
      if (strong && decided >= 4) break;
      const m = chess.move(pick.move);
      recapture = m.captured ? m.to : null;
      if (measure) {
        const after = chess.isGameOver() ? (chess.isCheckmate() ? 0 : 50) : (await engine.analyse(chess.fen(), { depth: 11 })).lines[0].win;
        if (before > 8 && before < 92) { loss[side][0] += Math.max(0, before - (100 - after)); loss[side][1]++; }
        before = after;
      }
    }
    let r = 0.5;
    if (chess.isCheckmate()) r = chess.turn() === 'w' ? 0 : 1;
    else if (!chess.isGameOver()) {
      win = (await engine.analyse(chess.fen(), { depth: 10 })).lines[0].win;
      if (chess.turn() === 'b') win = 100 - win;
      r = win > 75 ? 1 : win < 25 ? 0 : 0.5;
    }
    score[w][b][0] += r; score[w][b][1]++; score[b][w][0] += 1 - r; score[b][w][1]++;
  }
  engine.quit();
}
await Promise.all([1, 2, 3, 4].map(worker));

// Maximum-Likelihood-Elo, verankert an den UCI_Elo-Stufen
const elo = players.map((p) => p.a ?? 1000);
for (let it = 0; it < 20000; it++) {
  for (let i = 0; i < n; i++) {
    let grad = 0;
    for (let j = 0; j < players.length; j++) {
      const [s, c] = score[i][j];
      if (c) grad += Math.min(c - 0.25, Math.max(0.25, s)) - c / (1 + 10 ** ((elo[j] - elo[i]) / 400));
    }
    elo[i] += grad * 1.5;
  }
}
players.forEach((p, i) => console.log(p.a ? `UCI ${p.a}` : `Streuung ${p.s}`, 'Elo', Math.round(elo[i]), 'Verlust', (loss[i][0] / loss[i][1]).toFixed(2), 'n', loss[i][1]));
for (const [a, b] of pairs) console.log(JSON.stringify([players[a], players[b]]), score[a][b]);
