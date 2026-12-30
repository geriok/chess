import { Board } from '../board.js';
import { CLASSES, describe } from '../analysis.js';
import { HABITS, MOTIFS } from '../motifs.js';
import { schedule, trainingItems } from '../stats.js';
import { allGames, getMeta, setMeta } from '../store.js';
import { badge, fill, fmtWhen, h } from '../ui.js';
import { moveChip } from '../moves.js';
import { moveWords } from '../util.js';
import { play } from '../tactics.js';
import { isGoodMove } from './review.js';

export async function trainView(root, [motif]) {
  const games = await allGames();
  const load = async () => trainingItems(games, (await getMeta('training')) ?? {}, motif);
  const items = await load();
  const title = motif ? (MOTIFS[motif] ?? HABITS[motif])?.title ?? 'Training' : 'Training';
  const all = motif && h('a.btn', { href: '#/training' }, 'Alle Fehler üben');
  if (!items.length) {
    fill(root, h('section.narrow', h('h1', title), h('p.muted', 'Hier übst du Stellungen, in denen du selbst danebengegriffen hast. Sobald eine Partie mit Fehlern analysiert ist, geht es los.'), all || h('a.btn.primary', { href: '#/' }, 'Partie starten')));
    return;
  }
  let queue = items.filter((x) => x.isDue);
  const life = new AbortController();
  let board = null;

  const done = () => {
    board?.destroy(); board = null;
    fill(root, h('section.narrow', h('h1', title), h('p', 'Für heute alles erledigt.'),
      h('p.muted', `${items.length} ${items.length === 1 ? 'Stellung' : 'Stellungen'} aus deinen Partien. Gelöste kommen nach 1, 3, 7, 21 und 60 Tagen wieder, damit sie sitzen.`),
      h('div.actions', h('button.btn.primary', { type: 'button', onclick: async () => { queue = await load(); next(); } }, 'Trotzdem weiterüben'), all)));
  };

  const next = () => {
    const item = queue.shift();
    if (!item) return done();
    board?.destroy();
    const { ply: p } = item, { game } = p;
    const { fen, idea, move } = describe(game, p.ply);
    const last = game.moves[p.ply - 1];
    const lines = game.review.evals[p.ply];
    let failed = false, finished = false;
    const text = h('p');
    const extra = h('div.panel-body');
    const reset = () => board.set({ fen, lastMove: last, movable: game.color, arrows: [{ uci: p.uci, brush: 'red' }] });
    const record = async (ok) => {
      const state = (await getMeta('training')) ?? {};
      state[item.id] = schedule(state[item.id], ok);
      await setMeta('training', state);
    };
    const finish = (message) => {
      finished = true;
      text.textContent = message;
      fill(extra, h('p', idea), h('p.tip', MOTIFS[p.motif].tip),
        h('div.actions', h('button.btn.primary', { type: 'button', onclick: next }, 'Weiter'), h('a.btn', { href: `#/partie/${game.id}/${p.ply}` }, 'In der Partie ansehen')));
    };
    const solve = () => {
      if (!failed) record(false);
      failed = true;
      const best = lines[0].pv[0];
      board.set({ fen, lastMove: last, arrows: [{ uci: best }] });
      finish('Das war die Lösung:');
    };
    let busy = false;
    board = new Board({ orientation: game.color, onMove: async (uci) => {
      if (finished || busy) return;
      busy = true;
      const { chess, moves } = play(fen, [uci]);
      board.set({ fen: chess.fen(), lastMove: uci });
      text.textContent = 'Prüfe …';
      const ok = await isGoodMove(lines, fen, uci, life.signal).catch(() => null);
      if (ok === null) return;
      if (ok) {
        if (!failed) record(true);
        const best = lines[0].pv[0] === uci;
        finish(best ? 'Richtig, das ist der beste Zug.' : `${moveWords(moves[0])} ist gut. Am stärksten war dieser Zug:`);
      } else {
        if (!failed) record(false);
        failed = true;
        text.textContent = `${moveWords(moves[0])} reicht nicht. Versuch es noch einmal.`;
        setTimeout(() => { if (!finished && !life.signal.aborted) reset(); busy = false; }, 800);
        return;
      }
      busy = false;
    } });
    text.textContent = 'Finde einen besseren Zug als den roten Pfeil.';
    fill(extra, h('div.actions', h('button.btn', { type: 'button', onclick: solve }, 'Lösung zeigen'), all));
    fill(root, h('section.table',
      h('div.board-col', board.el),
      h('aside.panel', h('div.panel-body',
        h('h2', title),
        h('p.muted.num', `${fmtWhen(game.date)} · Zug ${Math.floor(p.ply / 2) + 1} · noch ${queue.length + 1}`),
        h('div.coach-head.quiz', badge(p.cls, CLASSES[p.cls].glyph, CLASSES[p.cls].label), h('span', 'Dein Fehler: '), moveChip(move)),
        text, extra))));
    reset();
  };
  next();
  return () => { life.abort(); board?.destroy(); };
}
