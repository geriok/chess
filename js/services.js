// Gemeinsame Dienste: Spiel-Engine, Eröffnungsbuch und die Analyse im Hintergrund.
import { Engine } from './engine.js';
import { evaluate, positions, review } from './analysis.js';
import { updateRating } from './rating.js';
import { allGames, deleteGame, getGame, getMeta, putGame, setMeta } from './store.js';
import { mean } from './util.js';
import { PLACEMENT_GAMES, inPlacement, placementGames, placementRating } from './placement.js';

export const events = new EventTarget();
const emit = (type, detail) => events.dispatchEvent(new CustomEvent(type, { detail }));

let main;
export function engine() {
  if (!main) {
    main = Engine.browser();
    main.onError = () => emit('engine-error');
  }
  return main;
}

let book;
export const openings = () => (book ??= fetch(new URL('../data/openings.json', import.meta.url)).then((r) => r.json()).catch(() => ({})));

const progress = new Map();
export const progressOf = (id) => progress.get(id);
let pool, chain = Promise.resolve();

/** Reiht eine Partie zur Analyse ein. Läuft weiter, auch wenn die Ansicht wechselt. */
export function analyseLater(id) {
  if (progress.has(id)) return;
  progress.set(id, 0);
  chain = chain.then(() => run(id)).catch((err) => { console.error(err); emit('failed', { id }); }).finally(() => progress.delete(id));
}

async function run(id) {
  const game = await getGame(id);
  if (!game || game.review) return;
  const size = Math.max(1, Math.min(3, (navigator.hardwareConcurrency ?? 2) - 1));
  pool ??= Array.from({ length: size }, () => { const e = Engine.browser(); e.onError = () => emit('engine-error'); return e; });
  const evals = await evaluate(pool, positions(game.moves), {
    onProgress: (p) => { progress.set(id, p); emit('progress', { id, value: p }); },
  });
  // Partie könnte inzwischen gelöscht worden sein
  if (!await getGame(id)) return;
  game.review = review(game, evals, await openings());
  const own = game.review[game.color];
  const profile = await getMeta('profile');
  const before = profile && { elo: profile.elo, sd: profile.sd };
  if (profile && game.placement) {
    // Testspiel: alle bisherigen gemeinsam auswerten. Gehört es zu einer alten Einstufung, zählt es nicht.
    if (inPlacement(profile) && game.placement === profile.placement.id) {
      const done = [...placementGames(await allGames(), profile), game];
      const after = placementRating(profile.start, done.map((g) => ({ score: g.score, oppElo: mean(g.bots) || g.opponent, avgLoss: g.review[g.color].avgLoss, relevantMoves: g.review[g.color].relevantMoves })));
      game.rating = { before: before.elo, after: after.elo };
      await setMeta('profile', { ...profile, ...after, placement: { ...profile.placement, done: done.length >= PLACEMENT_GAMES }, updated: Date.now() });
    }
  } else if (game.rated && profile) {
    const after = updateRating(before, { score: game.score, oppElo: mean(game.bots) || before.elo, avgLoss: own.avgLoss, relevantMoves: own.relevantMoves });
    game.rating = { before: before.elo, after: after.elo };
    await setMeta('profile', { ...profile, ...after, updated: Date.now() });
  }
  await putGame(game);
  emit('reviewed', { id });
}

export async function resumePending() {
  for (const g of await allGames()) if (!g.review) analyseLater(g.id);
}
export const removeGame = (id) => deleteGame(id);
