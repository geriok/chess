import { Chess } from '../../vendor/chessjs/chess.js';
import { Board, evalBar } from '../board.js';
import { CLASSES, ERRORS, SERIOUS, describe, leftHanging, lessonInput, moveReasons, positions, terminalLine } from '../analysis.js';
import { MOTIFS } from '../motifs.js';
import { analyseLater, engine, events, progressOf } from '../services.js';
import { getGame } from '../store.js';
import { badge, fill, fmtWhen, h, pct, segmented } from '../ui.js';
import { markPly, miniBoard, moveChip, moveTable } from '../moves.js';
import { evalText, mean, uciToMove } from '../util.js';
import { play } from '../tactics.js';
import { HELP, countHelp, helpAt } from '../help.js';
import { winChart } from '../charts.js';
import { hangingText, lesson } from '../coach.js';
import { impactBar, lessonBody, praiseBody, reasonList } from '../coachview.js';

const PHASES = { opening: 'Eröffnung', middlegame: 'Mittelspiel', endgame: 'Endspiel' };

export async function reviewView(root, [id, startPly]) {
  const game = await getGame(id);
  if (!game) { fill(root, h('section.narrow', h('h1', 'Partie nicht gefunden'), h('a.btn', { href: '#/partien' }, 'Zu den Partien'))); return; }
  if (game.review) { const r = new Review(root, game, startPly); return () => r.destroy(); }

  // Noch nicht analysiert: Fortschritt zeigen und danach öffnen
  const bar = h('progress', { max: 1, value: progressOf(id) ?? 0, 'aria-label': 'Analyse' });
  const text = h('p.muted', 'Stockfish sieht sich jede Stellung an.');
  fill(root, h('section.narrow', h('h1', 'Analyse läuft'), bar, text));
  let live = null, gone = false;
  const on = async (e) => {
    if (e.detail?.id !== id) return;
    if (e.type === 'progress') bar.value = e.detail.value;
    else if (e.type === 'failed') text.textContent = 'Die Analyse ist fehlgeschlagen. Lade die Seite neu, um es noch einmal zu versuchen.';
    else { const g = await getGame(id); if (!gone) live = new Review(root, g, startPly); }
  };
  const types = ['progress', 'reviewed', 'failed'];
  for (const t of types) events.addEventListener(t, on);
  analyseLater(id);
  return () => { gone = true; for (const t of types) events.removeEventListener(t, on); live?.destroy(); };
}

class Review {
  constructor(root, game, startPly) {
    this.game = game;
    this.review = game.review;
    this.me = game.color;
    this.pos = positions(game.moves);
    this.ply = startPly !== undefined ? Number(startPly) + 1 : 0; // Anzahl gespielter Halbzüge
    this.variation = null;
    this.retry = null;
    this.tab = startPly !== undefined ? 'moves' : 'summary';
    this.life = new AbortController();
    this.board = new Board({ orientation: this.me, onMove: (u) => this.onMove(u) });
    this.bar = evalBar();
    this.coach = h('div.coach', { 'aria-live': 'polite' });
    this.moves = h('div.moves.review-moves');
    this.body = h('div.panel-body');
    this.chart = winChart(this.review.plies, this.me, (ply) => this.go(ply));
    const nav = (label, title, fn) => h('button.btn', { type: 'button', title, 'aria-label': title, onclick: fn }, label);
    this.controls = h('div.controls',
      nav('«', 'Anfang', () => this.go(0)), nav('‹', 'Zurück', () => this.step(-1)),
      nav('›', 'Vor', () => this.step(1)), nav('»', 'Ende', () => this.go(this.pos.length - 1)),
      nav('Nächster Fehler', 'Springt zu deinem nächsten Fehler', () => this.nextError()));
    this.tabs = h('div');
    fill(root, h('section.table.review',
      h('div.board-col', h('div.board-row', this.bar, this.board.el), this.controls, this.chart.el),
      h('aside.panel', this.tabs, this.body)));
    this.key = (e) => {
      if (e.target.closest('input, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowLeft') this.step(-1); else if (e.key === 'ArrowRight') this.step(1); else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', this.key);
    this.openTab(this.tab);
    this.show();
  }

  openTab(tab) {
    this.tab = tab;
    fill(this.tabs, segmented([['summary', 'Bericht'], ['moves', 'Zug für Zug']], tab, (t) => this.openTab(t), 'Ansicht'));
    if (tab === 'summary') fill(this.body, this.summary());
    else { fill(this.body, this.coach, this.moves); this.moveList(); }
  }

  go(ply) {
    this.variation = null;
    this.retry = null;
    this.ply = Math.max(0, Math.min(this.pos.length - 1, ply));
    if (this.tab !== 'moves') this.openTab('moves');
    this.show();
  }

  step(d) {
    if (this.variation) {
      const v = this.variation;
      v.at = Math.min(v.moves.length, v.at + d);
      if (v.at <= 0) return this.go(v.back);
      return this.show();
    }
    this.go(this.ply + d);
  }

  nextError() {
    const { plies } = this.review;
    const bad = (i) => plies[i].color === this.me && SERIOUS.includes(plies[i].cls);
    for (let k = 0; k < plies.length; k++) {
      const i = (this.ply + k) % plies.length;
      if (bad(i)) return this.go(i + 1);
    }
  }

  /** Spielt eine Variante ab Stellung base (Halbzüge) auf dem Brett. */
  explore(base, ucis, at = 1) {
    this.variation = { base, moves: ucis, at, back: this.variation?.back ?? this.ply, fen: this.pos[base].fen };
    this.retry = null;
    this.show();
  }

  startRetry() {
    this.retry = { ply: this.ply - 1, state: 'ask' };
    this.variation = null;
    this.show();
  }

  get view() {
    if (this.retry) return { fen: this.pos[this.retry.ply].fen, last: this.game.moves[this.retry.ply - 1] };
    if (this.variation) {
      const v = this.variation;
      const { chess } = play(v.fen, v.moves.slice(0, v.at));
      return { fen: chess.fen(), last: v.moves[v.at - 1] };
    }
    return { fen: this.pos[this.ply].fen, last: this.game.moves[this.ply - 1] };
  }

  async onMove(uci) {
    if (this.retry) return this.judge(uci);
    if (this.variation) {
      const v = this.variation;
      v.moves = [...v.moves.slice(0, v.at), uci];
      v.at = v.moves.length;
      return this.show();
    }
    if (this.game.moves[this.ply] === uci) return this.go(this.ply + 1);
    this.explore(this.ply, [uci]);
  }

  async judge(uci) {
    const { ply } = this.retry;
    const retry = this.retry;
    const fen = this.pos[ply].fen;
    this.board.set({ fen: play(fen, [uci]).chess.fen(), lastMove: uci });
    retry.uci = uci;
    retry.state = await isGoodMove(this.review.evals[ply], fen, uci, this.life.signal) ? 'right' : 'wrong';
    if (this.retry !== retry) return;
    this.drawCoach();
    if (retry.state === 'wrong') setTimeout(() => { if (this.retry === retry && retry.uci === uci) this.show(); }, 900);
  }

  /** Etikett und Hinweis eines Zugs. „Exzellent“ gilt nicht, wenn dabei eine Figur gratis stehen bleibt. */
  verdict(i) {
    const p = this.review.plies[i];
    const left = leftHanging({ fen: this.pos[i].fen, move: this.pos[i + 1].move, cls: p.cls, winBefore: p.winBefore });
    return left ? { cls: 'decided', note: hangingText(left, p.color === this.me, p.winBefore) } : { cls: p.cls, note: null };
  }

  /** Was will der Bot mit seinem Zug? */
  reasons(i) {
    const { move } = this.pos[i + 1];
    return moveReasons(this.pos[i].fen, move, null, { moves: [move, ...play(move.after, this.review.evals[i + 1][0].pv).moves] }).slice(0, 2);
  }

  show() {
    const { fen, last } = this.view;
    const p = !this.variation && !this.retry && this.ply > 0 ? this.review.plies[this.ply - 1] : null;
    const arrows = [];
    if (p && ERRORS.includes(p.cls)) {
      const best = this.review.evals[this.ply - 1][0].pv[0];
      if (best) arrows.push({ uci: best, brush: 'green' });
    }
    this.board.set({
      fen, lastMove: last, movable: 'both', arrows,
      mark: p && { square: p.uci.slice(2, 4), cls: this.verdict(this.ply - 1).cls },
    });
    this.chart.select(this.variation ? null : this.ply);
    this.drawCoach();
    this.markMove();
    this.updateEval(fen);
  }

  async updateEval(fen) {
    this.probe?.abort();
    const turn = fen.split(' ')[1];
    const draw = (line) => this.bar.update(turn === 'w' ? line.win : 100 - line.win, evalText(line, turn), this.me);
    if (this.retry) return draw(this.review.evals[this.retry.ply][0]);
    if (!this.variation) { this.lines = this.review.evals[this.ply]; draw(this.lines[0]); this.drawLines(fen); return; }
    const end = terminalLine(fen);
    if (end) { this.lines = []; draw(end.mate === 0 ? { ...end } : end); this.drawLines(fen); return; }
    const probe = this.probe = new AbortController();
    this.lines = null;
    this.drawLines(fen);
    try {
      const update = ({ lines }) => { if (probe.signal.aborted) return; this.lines = lines; draw(lines[0]); this.drawLines(fen); };
      update(await engine().analyse(fen, { depth: 16, movetime: 2500, multipv: 3, signal: probe.signal, onUpdate: (r) => r.depth >= 8 && update(r) }));
    } catch { /* abgebrochen */ }
  }

  drawLines(fen) {
    if (!this.linesEl) return;
    const turn = fen.split(' ')[1];
    if (!this.lines) return fill(this.linesEl, h('p.small.muted', 'Rechnet …'));
    fill(this.linesEl, this.lines.filter((l) => l.pv.length).map((l) => {
      const { moves } = play(fen, l.pv.slice(0, 6));
      return h('button.line', { type: 'button', onclick: () => this.playLine(l.pv) },
        h('span.num.ev', evalText(l, turn)), h('span.line-moves', moves.slice(0, 4).map(moveChip)));
    }));
  }

  playLine(pv) {
    if (this.variation) {
      const v = this.variation;
      const at = v.at + 1;
      v.moves = [...v.moves.slice(0, v.at), ...pv];
      v.at = at;
      this.show();
    } else this.explore(this.ply, [...pv]);
  }

  drawCoach() {
    this.linesEl = h('div.lines');
    const engineLines = h('details.more', { open: this.showLines, ontoggle: (e) => { this.showLines = e.target.open; } }, h('summary', 'Beste Züge ab hier'), this.linesEl);
    const { plies } = this.review;
    if (this.retry) return this.drawRetry();
    if (this.variation) {
      const v = this.variation;
      const { moves } = play(v.fen, v.moves);
      return fill(this.coach,
        h('div.coach-head', h('strong', 'Variante')),
        h('div.var-moves', moves.map((m, i) => h('button.mv', { type: 'button', 'data-current': i + 1 === v.at, onclick: () => { v.at = i + 1; this.show(); } }, moveChip(m)))),
        h('div.actions', h('button.btn', { type: 'button', onclick: () => this.go(v.back) }, 'Zurück zur Partie')),
        engineLines);
    }
    if (this.ply === 0) {
      return fill(this.coach,
        h('div.coach-head', h('strong', 'Grundstellung')),
        h('p', 'Blättere mit › durch die Partie oder probier auf dem Brett eigene Züge aus.'), engineLines);
    }
    const p = plies[this.ply - 1];
    const own = p.color === this.me;
    const error = ERRORS.includes(p.cls);
    const { cls, note } = this.verdict(this.ply - 1);
    const c = CLASSES[cls];
    const l = own && lesson(lessonInput(this.game, this.ply - 1));
    const info = !own && error && describe(this.game, this.ply - 1);
    fill(this.coach,
      h('div.coach-head', badge(cls, c.glyph, c.label), h('strong', own ? 'Du' : 'Bot'), moveChip(this.pos[this.ply].move), h('span', c.label),
        p.loss >= 1 && h('span.num.muted', `−${Math.round(p.loss)} %`)),
      own && h('p.shout', l.shout),
      l?.error ? lessonBody(l) : [h('p', note ?? coachText(p, own, this.review)), !note && (own ? praiseBody(l) : !error && reasonList(this.reasons(this.ply - 1))), own && p.loss >= 1 && impactBar(l.impact)],
      info?.best && h('p.better', h('strong', 'Besser'), moveChip(info.best)),
      own && helpLines(this.game, this.ply - 1, this.pos[this.ply - 1].fen),
      own && p.habits?.includes('fast') && h('p.small.muted.num', `Gespielt nach nur ${p.time.toLocaleString('de-DE')} s.`),
      error && h('div.actions',
        own && h('button.btn', { type: 'button', onclick: () => this.startRetry() }, 'Selbst versuchen'),
        h('button.btn', { type: 'button', onclick: () => this.explore(this.ply - 1, this.review.evals[this.ply - 1][0].pv) }, 'Besseren Zug zeigen'),
        own && this.review.evals[this.ply][0].pv.length > 0 && h('button.btn', { type: 'button', onclick: () => this.explore(this.ply - 1, [p.uci, ...this.review.evals[this.ply][0].pv], 2) }, 'Was passiert dann?')),
      engineLines);
  }

  drawRetry() {
    const { state, ply } = this.retry;
    const p = this.review.plies[ply];
    const text = {
      ask: 'Finde auf dem Brett einen besseren Zug.',
      wrong: 'Noch nicht. Schau, was der Gegner darauf antworten kann.',
      right: 'Richtig, das hält deine Chancen.',
    }[state];
    fill(this.coach,
      h('div.coach-head', h('strong', 'Selbst versuchen')),
      h('p', text),
      state === 'right' && h('p', describe(this.game, ply).idea),
      h('div.actions',
        state !== 'right' && h('button.btn', { type: 'button', onclick: () => { const b = this.review.evals[ply][0].pv; this.explore(ply, b); } }, 'Lösung zeigen'),
        h('button.btn', { type: 'button', onclick: () => this.go(ply + 1) }, 'Zurück zur Partie')));
  }

  moveList() {
    moveTable(this.moves, this.pos.slice(1).map((x) => x.move), { me: this.me, pick: (ply) => this.go(ply), extra: (i) => {
      const { cls } = this.review.plies[i];
      return !['good', 'excellent', 'best', 'forced', 'book'].includes(cls) && badge(cls, CLASSES[cls].glyph, CLASSES[cls].label);
    } });
    this.markMove();
  }

  markMove() {
    if (!this.variation) markPly(this.moves, this.ply);
  }

  summary() {
    const { game, review } = this;
    const me = review[this.me], bot = review[this.me === 'w' ? 'b' : 'w'];
    const own = review.plies.map((p, i) => ({ ...p, i })).filter((p) => p.color === this.me);
    const key = own.filter((p) => SERIOUS.includes(p.cls)).sort((a, b) => b.loss - a.loss).slice(0, 5).sort((a, b) => a.i - b.i);
    const change = game.rating && Math.round(game.rating.after) - Math.round(game.rating.before);
    const lost = new Map();
    for (const p of own) if (SERIOUS.includes(p.cls) && p.motif !== 'positional') lost.set(p.motif, (lost.get(p.motif) ?? 0) + p.loss);
    const focus = [...lost].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([m]) => MOTIFS[m]);
    const row = (label, a, b) => h('tr', h('th', { scope: 'row' }, label), h('td.num', a), h('td.num', b));
    return [
      h('div', h('h2', `${game.score === 1 ? 'Gewonnen' : game.score === 0 ? 'Verloren' : 'Remis'}, ${game.reason}`),
        h('p.muted', `${fmtWhen(game.date)} · ${game.color === 'w' ? 'Weiss' : 'Schwarz'}`)),
      h('table.compare',
        h('thead', h('tr', h('td'), h('th', { scope: 'col' }, 'Du'), h('th', { scope: 'col' }, 'Bot'))),
        h('tbody',
          h('tr.hero', h('th', { scope: 'row' }, 'Genauigkeit'), h('td.num', pct(me.accuracy)), h('td.num', pct(bot.accuracy))),
          row('Gespielt wie', me.elo ? `~${Math.round(me.elo / 10) * 10}` : '–', game.bots.length ? `~${Math.round(mean(game.bots) / 10) * 10}` : '–'))),
      game.rating && h('p.num', `Rating ${Math.round(game.rating.before)} → ${Math.round(game.rating.after)} (${change >= 0 ? '+' : '−'}${Math.abs(change)})`),
      helpSummary(game),
      h('h3', 'Entscheidende Momente'),
      key.length ? [legend(), h('div.moments', key.map((p) => {
        const d = describe(game, p.i);
        return h('button.moment', { type: 'button', onclick: () => this.go(p.i + 1) },
          miniBoard({ fen: d.fen, orientation: this.me, arrows: errorArrows(d) }),
          h('span.moment-text',
            h('strong', MOTIFS[p.motif].title), h('span.small.muted.num', `Zug ${Math.floor(p.i / 2) + 1} · −${Math.round(p.loss)} % Gewinnchance`),
            h('span.pair', h('span', 'Du'), moveChip(d.move)), d.best && h('span.pair', h('span', 'Besser'), moveChip(d.best))));
      }))]
        : h('p.muted', 'Keine groben Fehler. Stark gespielt.'),
      focus.length > 0 && [h('h3', 'Nimm das mit'), h('ul.tips', focus.map((m) => h('li', m.tip)))],
      h('details.more', h('summary', 'Mehr Zahlen'), h('table.compare', h('tbody', Object.entries(PHASES).map(([k, label]) => row(label, pct(me.phases[k]), pct(bot.phases[k]))), Object.entries(CLASSES).filter(([k]) => me.counts[k] || bot.counts[k]).map(([k, c]) =>
        h('tr', h('th', { scope: 'row' }, badge(k, c.glyph, c.label), ` ${c.label}`), h('td.num', me.counts[k] ?? 0), h('td.num', bot.counts[k] ?? 0)))))),
      h('div.actions', h('button.btn', { type: 'button', onclick: (e) => copyPgn(game, review, e.currentTarget) }, 'PGN kopieren')),
    ];
  }

  destroy() {
    this.life.abort();
    this.probe?.abort();
    document.removeEventListener('keydown', this.key);
    this.board.destroy();
  }
}

/** Welche Hilfe gab es bei diesem Zug? */
function helpLines(game, ply, fen) {
  return helpAt(game, ply).map(({ type, uci }) => {
    const move = uci && play(fen, [uci]).moves[0];
    const same = uci === game.moves[ply];
    const text = type === 'tip' ? (same ? 'Tipp genommen und gespielt' : 'Tipp genommen, aber anders gespielt')
      : type === 'takeback' ? 'Hier zurückgenommen, vorher gespielt' : same ? 'Erklärung angesehen' : 'Erklärung angesehen zum ersten Versuch';
    return h('p.help.small', h('span', text), move && !(same && type !== 'takeback') && moveChip(move));
  });
}
function helpSummary(game) {
  const count = Object.entries(countHelp(game.help));
  if (count.length) return h('p.muted', `Mit Hilfe gespielt: ${count.map(([t, n]) => `${n}× ${HELP[t]}`).join(', ')}. Deshalb ungewertet.`);
  return game.rated === false && h('p.muted', 'Mit Hilfe gespielt, deshalb ungewertet.');
}

export const legend = () => h('p.legend.small', h('span.key.bad', 'dein Zug'), h('span.key.good', 'besser'));
/** Rot: gespielt, grün: besser. */
export const errorArrows = (d) => [{ uci: d.move.from + d.move.to, kind: 'bad' }, ...(d.best ? [{ uci: d.best.from + d.best.to, kind: 'good' }] : [])];

function coachText(p, own, review) {
  if (ERRORS.includes(p.cls)) return p.cls === 'inaccuracy' ? 'Der Bot spielt ungenau.' : 'Der Bot macht einen Fehler. Das ist deine Chance.';
  return {
    book: review.opening ? `Bekannte Theorie: ${review.opening.replace(/^\S+ /, '')}.` : 'Bekannte Eröffnungstheorie.',
    forced: 'Der einzige legale Zug.',
    brilliant: own ? 'Du opferst Material, und es ist genau richtig.' : 'Der Bot opfert Material, und es ist genau richtig.',
    great: 'Der einzige Zug, der die Stellung hält oder gewinnt. Alles andere war deutlich schlechter.',
    best: 'Auch die erste Wahl der Engine.',
    excellent: 'Praktisch gleich gut wie der beste Zug.',
    good: 'Solide. Es gab etwas leicht Besseres.',
  }[p.cls];
}

/** Gilt ein Zug als Lösung? Gleich gut wie der beste, mit etwas Toleranz. */
export async function isGoodMove(lines, fen, uci, signal) {
  const best = lines[0].win;
  if (lines[0].pv[0] === uci) return true;
  const known = lines.find((l) => l.pv[0] === uci);
  let win = known?.win;
  if (win === undefined) {
    const { chess } = play(fen, [uci]);
    const end = terminalLine(chess.fen());
    const line = end ?? (await engine().analyse(chess.fen(), { depth: 14, signal })).lines[0];
    win = 100 - line.win;
  }
  return best - win < 4;
}

async function copyPgn(game, review, btn) {
  const chess = new Chess();
  const names = game.color === 'w' ? ['Ich', 'Bot'] : ['Bot', 'Ich'];
  const white = game.score === 0.5 ? '1/2-1/2' : (game.score === 1) === (game.color === 'w') ? '1-0' : '0-1';
  chess.setHeader('Event', 'Partie gegen den Bot');
  chess.setHeader('Date', new Date(game.date).toISOString().slice(0, 10).replaceAll('-', '.'));
  chess.setHeader('White', names[0]); chess.setHeader('Black', names[1]); chess.setHeader('Result', white);
  if (review.opening) chess.setHeader('ECO', review.opening.split(' ')[0]);
  for (const u of game.moves) chess.move(uciToMove(u));
  try { await navigator.clipboard.writeText(chess.pgn()); btn.textContent = 'Kopiert'; }
  catch { btn.textContent = 'Kopieren nicht möglich'; }
  setTimeout(() => { btn.textContent = 'PGN kopieren'; }, 1500);
}
