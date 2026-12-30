// Kalibriert den Bot. Verschiedene Streuungen des heutigen Bots spielen gegeneinander, gegen
// Stockfishs UCI_Elo-Stufen und gegen die erste Fassung des Bots (ohne visibleGifts), deren
// Elo-Werte feststehen. So bleibt die Skala dieselbe wie in allen bisherigen Partien.
// Aufruf: node tools/calibrate.js [Minuten]
import { Chess } from '../vendor/chessjs/chess.js';
import { nodeEngine } from './node-engine.js';
import { pickMove, visibleGifts, BOT_DEPTH } from '../js/bot.js';

const deadline = Date.now() + Number(process.argv[2] ?? 8) * 60_000;
const FIRST = [[110, 90], [380, 40], [730, 20], [1080, 11], [1350, 6], [1865, 3]]; // Elo, Streuung der ersten Fassung
// 90 fehlt: Dort übersieht der Bot jedes Geschenk und ist mit der ersten Fassung identisch (Elo 110).
const spreads = [7, 11, 16, 23, 33, 48];
const players = [...spreads.map((s) => ({ s })), ...FIRST.map(([elo, s]) => ({ elo, s, first: true })), { elo: 1320, uci: true }];
const n = spreads.length, first = (i) => n + i;
const pairs = [
  [0, first(5)], [0, first(4)], [1, first(4)], [1, first(5)], [1, n + 6], [2, first(4)], [2, first(3)], [2, n + 6],
  [3, first(3)], [3, first(4)], [4, first(2)], [4, first(3)], [5, first(1)], [5, first(2)],
];
const score = players.map(() => players.map(() => [0, 0]));
let next = 0;

async function choose(engine, fen, p, recapture) {
  if (p.uci) return { move: (await engine.analyse(fen, { movetime: 60, elo: p.elo })).best, win: null };
  const { lines } = await engine.analyse(fen, { depth: BOT_DEPTH, multipv: 256 });
  return { move: pickMove(lines, p.s, { recapture, gifts: p.first ? null : visibleGifts(fen, lines) }), win: lines[0].win };
}

async function worker() {
  const engine = nodeEngine();
  while (Date.now() < deadline) {
    const k = next++;
    const pair = pairs[k % pairs.length];
    const [w, b] = Math.floor(k / pairs.length) % 2 ? pair : [...pair].reverse();
    const chess = new Chess();
    await engine.newGame();
    const strong = [w, b].every((i) => players[i].uci || players[i].s <= 33);
    let recapture = null, decided = 0;
    // zufällige erste Züge für Abwechslung
    for (let i = 0; i < 2; i++) { const m = chess.moves(); chess.move(m[Math.floor(Math.random() * m.length)]); }
    while (!chess.isGameOver() && chess.history().length < 160) {
      const pick = await choose(engine, chess.fen(), players[chess.turn() === 'w' ? w : b], recapture);
      // Klar entschiedene Partien zwischen stärkeren Spielern nicht zu Ende schieben
      if (pick.win !== null) decided = pick.win > 98 || pick.win < 2 ? decided + 1 : 0;
      if (strong && decided >= 4) break;
      const m = chess.move(pick.move);
      recapture = m.captured ? m.to : null;
    }
    let r = 0.5;
    if (chess.isCheckmate()) r = chess.turn() === 'w' ? 0 : 1;
    else if (!chess.isGameOver()) {
      let { win } = (await engine.analyse(chess.fen(), { depth: 10 })).lines[0];
      if (chess.turn() === 'b') win = 100 - win;
      r = win > 75 ? 1 : win < 25 ? 0 : 0.5;
    }
    score[w][b][0] += r; score[w][b][1]++; score[b][w][0] += 1 - r; score[b][w][1]++;
  }
  engine.quit();
}
await Promise.all([1, 2, 3, 4].map(worker));

console.log('Partien', next);
// Maximum-Likelihood-Elo; feste Werte bleiben stehen
const elo = players.map((p) => p.elo ?? 1000);
const info = players.map(() => 0);
for (let it = 0; it < 20000; it++) {
  for (let i = 0; i < n; i++) {
    let grad = 0;
    info[i] = 0;
    for (let j = 0; j < players.length; j++) {
      const [s, c] = score[i][j];
      if (!c) continue;
      const e = 1 / (1 + 10 ** ((elo[j] - elo[i]) / 400));
      grad += Math.min(c - 0.25, Math.max(0.25, s)) - c * e;
      info[i] += c * e * (1 - e) * (Math.log(10) / 400) ** 2;
    }
    elo[i] += grad * 1.5;
  }
}
for (let i = 0; i < n; i++) console.log(`Streuung ${players[i].s} Elo ${Math.round(elo[i])} ± ${Math.round(1 / Math.sqrt(info[i]))}`);
for (const [a, b] of pairs) console.log(JSON.stringify([players[a], players[b]]), score[a][b].join(' von '));
