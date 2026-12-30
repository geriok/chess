import { mean } from './util.js';
import { ERRORS, SERIOUS } from './analysis.js';
import { HABITS } from './motifs.js';

const DAY = 86_400_000;
const INTERVALS = [1, 3, 7, 21, 60]; // Tage je Lernstufe

export const ownPlies = (game) => (game.review?.plies ?? []).map((p, i) => ({ ...p, ply: i, game })).filter((p) => p.color === game.color);

/** Fasst alle Fehler nach Motiv zusammen, teuerste zuerst. */
export function errorSummary(games) {
  const reviewed = games.filter((g) => g.review);
  const cut = Math.floor(reviewed.length / 2);
  const motifs = new Map(), habits = new Map();
  let total = 0;
  reviewed.forEach((game, gi) => {
    for (const p of ownPlies(game)) {
      if (!ERRORS.includes(p.cls)) continue;
      total += p.loss;
      for (const [map, key] of [[motifs, p.motif], ...(p.habits ?? []).map((x) => [habits, x])]) {
        if (!map.has(key)) map.set(key, { key, count: 0, lost: 0, early: 0, late: 0, examples: [] });
        const m = map.get(key);
        m.count++; m.lost += p.loss;
        m[gi < cut ? 'early' : 'late']++;
        m.examples.push(p);
      }
    }
  });
  const finish = (map) => [...map.values()].map((m) => ({
    ...m,
    share: total ? m.lost / total : 0,
    perGame: m.count / reviewed.length,
    // Vergleich ältere gegen neuere Hälfte, erst ab 6 Partien aussagekräftig
    trend: reviewed.length >= 6 ? m.late / (reviewed.length - cut) - m.early / cut : null,
    examples: m.examples.sort((a, b) => b.game.date - a.game.date || b.loss - a.loss),
  })).sort((a, b) => (a.key === 'positional') - (b.key === 'positional') || b.lost - a.lost); // Unbenanntes zuletzt
  return { games: reviewed.length, motifs: finish(motifs), habits: finish(habits).filter((x) => HABITS[x.key]) };
}

export function phaseSummary(games) {
  const out = {};
  for (const ph of ['opening', 'middlegame', 'endgame']) {
    const xs = games.filter((g) => g.review).map((g) => g.review[g.color].phases[ph]).filter((x) => x !== null && x !== undefined);
    out[ph] = { accuracy: xs.length ? mean(xs) : null, games: xs.length };
  }
  return out;
}

export function openingSummary(games) {
  const map = new Map();
  for (const g of games) {
    if (!g.review?.opening) continue;
    const name = g.review.opening.replace(/^\S+ /, '').split(':')[0];
    const key = `${name}|${g.color}`;
    if (!map.has(key)) map.set(key, { name, color: g.color, games: 0, score: 0, acc: [] });
    const o = map.get(key);
    o.games++; o.score += g.score; o.acc.push(g.review[g.color].accuracy);
  }
  return [...map.values()].map((o) => ({ ...o, accuracy: mean(o.acc) })).sort((a, b) => b.games - a.games);
}

/** Übungsstellungen aus eigenen Fehlern, fällige zuerst (Leitner-System). */
export function trainingItems(games, progress = {}, motif = null, now = Date.now()) {
  return games.flatMap((g) => ownPlies(g))
    .filter((p) => SERIOUS.includes(p.cls) && (!motif || p.motif === motif || p.habits?.includes(motif)))
    .map((p) => {
      const id = `${p.game.id}:${p.ply}`;
      const state = progress[id] ?? { box: 0, due: 0 };
      return { id, ply: p, ...state, isDue: state.due <= now };
    })
    .sort((a, b) => a.box - b.box || a.due - b.due || b.ply.loss - a.ply.loss);
}

export function schedule(state = { box: 0 }, solved, now = Date.now()) {
  if (!solved) return { box: 0, due: now + DAY / 2, at: now };
  const box = Math.min(state.box + 1, INTERVALS.length);
  return { box, due: now + INTERVALS[box - 1] * DAY, at: now };
}
