// Prüft die Anpassung: künstliche Spieler fester Stärke spielen nacheinander gegen den
// adaptiven Bot, Rating und Analyse laufen wie in der App.
// Aufruf: node tools/simulate.js [Sekunden] [Ausgabedatei für eine Speicherdatei]
//         EINSTUFUNG=1 node tools/simulate.js   prüft stattdessen die 5 Testspiele
import { writeFileSync, readFileSync } from 'node:fs';
import { Chess } from '../vendor/chessjs/chess.js';
import { nodeEngine } from './node-engine.js';
import { botMove, pickMove, BOT_DEPTH } from '../js/bot.js';
import { botTarget, updateRating, START_SD } from '../js/rating.js';
import { evaluate, positions, relevant, review } from '../js/analysis.js';
import { PLACEMENT_GAMES, placementOpponent, placementRating } from '../js/placement.js';
import { weaknessProfile } from '../js/weakness.js';
import { mean, moveToUci, posKey, uciToMove } from '../js/util.js';

const placement = process.env.EINSTUFUNG === '1';
const until = Date.now() + Number(process.argv[2] ?? 90) * 1000;
const openings = JSON.parse(readFileSync(new URL('../data/openings.json', import.meta.url)));

async function player(spread, soll) {
  const engine = nodeEngine();
  let state = { elo: 800, sd: START_SD };
  const games = [], log = [], results = [];
  while (placement ? games.length < PLACEMENT_GAMES : Date.now() < until) {
    const chess = new Chess(), color = games.length % 2 ? 'b' : 'w', bots = [], losses = [], times = [];
    let before = null, last = null;
    const profile = placement ? null : weaknessProfile(games);
    const opponent = placement && placementOpponent(state.elo);
    await engine.newGame();
    while (!chess.isGameOver() && chess.history().length < 160) {
      const fen = chess.fen();
      let uci;
      if (chess.turn() === color) {
        before = (await engine.analyse(fen, { depth: 12 })).lines[0].win;
        uci = pickMove((await engine.analyse(fen, { depth: BOT_DEPTH, multipv: 256 })).lines, spread, { recapture: last?.captured && last.to });
      } else {
        const win = 100 - (await engine.analyse(fen, { depth: 12 })).lines[0].win;
        if (before !== null && openings[posKey(fen)] === undefined && relevant(before)) losses.push(Math.max(0, before - win));
        const elo = opponent || botTarget(state, { losses, playerWin: win, previous: bots.at(-1) ?? null });
        bots.push(elo);
        uci = await botMove(engine, fen, elo, { recapture: last?.captured && last.to, profile });
      }
      last = chess.move(uciToMove(uci));
      times.push(5);
    }
    let score = chess.isCheckmate() ? (chess.turn() === color ? 0 : 1) : 0.5;
    if (!chess.isGameOver()) { // abgebrochen: nach Bewertung werten
      const w = (await engine.analyse(chess.fen(), { depth: 12 })).lines[0].win;
      const mine = chess.turn() === color ? w : 100 - w;
      score = mine > 75 ? 1 : mine < 25 ? 0 : 0.5;
    }
    const game = { id: `s${games.length}`, date: Date.now() - 86400000 * (30 - games.length), color, moves: chess.history({ verbose: true }).map(moveToUci), times, bots, challenge: 'normal', rated: true, clock: null, score, reason: chess.isCheckmate() ? 'Schachmatt' : score === 0.5 ? 'Remis' : 'Aufgabe' };
    game.review = review(game, await evaluate([engine], positions(game.moves), { depth: 12, movetime: 300 }), openings);
    const own = game.review[color];
    const result = { score, oppElo: mean(bots), avgLoss: own.avgLoss, relevantMoves: own.relevantMoves };
    results.push(result);
    const next = placement ? placementRating(800, results) : updateRating(state, result);
    game.rating = { before: state.elo, after: next.elo };
    state = next;
    games.push(game);
    log.push(`${score}@${Math.round(mean(bots))}→${Math.round(state.elo)}${chess.isCheckmate() ? '#' : ''}(${own.avgLoss.toFixed(1)})`);
  }
  engine.quit();
  if (placement) log.push(`=> ± ${Math.round(state.sd)}`);
  console.log(`Spieler ~${soll}: ${mean(games.map((g) => g.score)).toFixed(2)} Punkte/Partie |`, log.join('  '));
  return { games, state };
}
const [, mid] = await Promise.all([player(40, 380), player(20, 730), player(11, 1080), player(6, 1350)]);
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ format: 'chess-backup', version: 1, games: mid.games, meta: { profile: { ...mid.state, start: 800 }, settings: {} } }));
