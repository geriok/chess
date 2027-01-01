import { Chess } from '../../vendor/chessjs/chess.js';
import { Board } from '../board.js';
import { Aborted } from '../engine.js';
import { botMove } from '../bot.js';
import { botTarget, CHALLENGE, START_SD } from '../rating.js';
import { CLASSES, classify, relevant, terminalLine } from '../analysis.js';
import { lesson, tip } from '../coach.js';
import { impactBar, lessonShort, praiseBody, tipBody } from '../coachview.js';
import { analyseLater, engine, events, openings, progressOf } from '../services.js';
import { allGames, getMeta, setMeta, putGame, getGame } from '../store.js';
import { MOTIFS } from '../motifs.js';
import { PLACEMENT_GAMES, inPlacement, newPlacement, placementGames, placementOpponent } from '../placement.js';
import { fileLine } from './file.js';
import { mainWeakness, weaknessProfile } from '../weakness.js';
import { markPly, moveChip, moveTable } from '../moves.js';
import { addHelp, undoHelp } from '../help.js';
import { badge, h, fill, segmented, sound } from '../ui.js';
import { phaseOf } from '../tactics.js';
import { VALUE, moveToUci, other, posKey, uciToMove } from '../util.js';

const LEVELS = [
  ['Keine Ahnung', 800], ['Ich kenne gerade die Regeln', 400], ['Ich spiele ab und zu', 800],
  ['Ich spiele regelmässig', 1200], ['Ich spiele im Verein', 1700],
];
const CLOCKS = { none: ['Ohne Uhr', null], rapid10: ['10 min', [600, 0]], rapid15: ['15 | 10', [900, 10]], blitz: ['5 | 3', [300, 3]] };

export async function playView(root) {
  const [profile, current, settings] = await Promise.all([getMeta('profile'), getMeta('current'), getMeta('settings')]);
  let game = null, stopWaiting = null;
  let weakness = weaknessProfile(await allGames());
  const start = async () => {
    stopWaiting?.();
    stopWaiting = null;
    weakness = weaknessProfile(await allGames());
    game?.destroy();
    game = null;
    const p = await getMeta('profile');
    if (!p) return onboarding(root, start);
    if (inPlacement(p)) {
      stopWaiting = placementSetup(root, p, await allGames(), (state) => { game = new Game(root, state, p, settings ?? {}, null, start); }, start);
      return;
    }
    setup(root, p, (await getMeta('settings')) ?? {}, weakness, (state) => { game = new Game(root, state, p, settings ?? {}, weakness, start); });
  };
  if (profile && current) game = new Game(root, current, profile, settings ?? {}, current.placement ? null : weakness, start);
  else await start();
  return () => { stopWaiting?.(); game?.destroy(); };
}

function onboarding(root, done) {
  const save = async (elo) => {
    await setMeta('profile', { elo, sd: START_SD, start: elo, placement: newPlacement(), updated: Date.now() });
    done();
  };
  const input = h('input', { type: 'number', min: 100, max: 3000, step: 1, inputmode: 'numeric', placeholder: 'z. B. 1050', id: 'elo', required: true });
  fill(root, h('section.narrow',
    h('h1', 'Wie gut spielst du?'),
    h('p.muted', `Nur der Startpunkt fürs erste Testspiel. Dein Rating ermitteln wir danach in ${PLACEMENT_GAMES} Partien.`),
    h('div.choices', LEVELS.map(([text, elo]) => h('button.choice', { type: 'button', onclick: () => save(elo) }, h('span', text), h('span.num.muted', `ca. ${elo}`)))),
    h('form.inline', { onsubmit: (e) => { e.preventDefault(); save(Number(input.value)); } },
      h('label', { for: 'elo' }, 'Oder dein Rating von chess.com'), input, h('button.btn', 'Übernehmen')),
    fileLine(done),
  ));
}

/** Startseite während der Einstufung. Liefert eine Aufräumfunktion. */
function placementSetup(root, profile, games, begin, refresh) {
  const played = placementGames(games, profile);
  const pending = games.find((g) => g.placement === profile.placement.id && !g.review);
  const n = played.length + 1;
  const status = h('p.muted.num');
  const update = () => { status.textContent = `Das letzte Testspiel wird noch ausgewertet, ${Math.round((progressOf(pending.id) ?? 0) * 100)} %`; };
  const on = (e) => {
    if (e.detail?.id !== pending.id) return;
    if (e.type === 'progress') update();
    else if (e.type === 'reviewed') refresh();
    else status.textContent = 'Die Auswertung ist fehlgeschlagen. Lade die Seite neu, dann läuft sie noch einmal.';
  };
  const types = ['progress', 'reviewed', 'failed'];
  if (pending) { update(); analyseLater(pending.id); for (const t of types) events.addEventListener(t, on); }
  fill(root, h('section.narrow',
    h('h1', `Testspiel ${Math.min(n, PLACEMENT_GAMES)} von ${PLACEMENT_GAMES}`),
    h('p', 'Spiel ganz normal und so gut du kannst.'),
    played.length > 0 && h('ol.steps', played.map((g) => h('li', h('a', { href: `#/partie/${g.id}` }, g.score === 1 ? 'Sieg' : g.score === 0 ? 'Niederlage' : 'Remis'), h('span.num.muted', ` gegen ${g.opponent}, danach geschätzt ${Math.round(g.rating?.after ?? profile.elo)}`)))),
    pending ? status : h('button.btn.primary.big', { type: 'button', onclick: () => begin({
      id: `g${Date.now()}`, date: Date.now(), challenge: 'normal', rated: true,
      placement: profile.placement.id, opponent: placementOpponent(profile.elo),
      color: n % 2 ? 'w' : 'b', moves: [], times: [], bots: [], losses: {}, clock: null,
    }) }, 'Testspiel starten'),
    h('p.small.muted', 'Ohne Uhr, Tipps und Zurücknehmen, damit die Messung stimmt.'),
    fileLine(refresh)));
  return () => { for (const t of types) events.removeEventListener(t, on); };
}

function setup(root, profile, settings, weakness, begin) {
  const target = mainWeakness(weakness);
  const opts = { color: settings.color ?? 'random', challenge: settings.challenge ?? 'normal', clock: settings.clock ?? 'none' };
  const hint = h('p.muted');
  const showHint = () => {
    const c = CHALLENGE[opts.challenge];
    hint.textContent = `Startet bei etwa ${Math.round(profile.elo + c.margin)}, ${c.hint}.`;
  };
  showHint();
  fill(root, h('section.narrow',
    h('h1', 'Neue Partie'),
    h('p.lead', 'Dein geschätztes Rating: ', h('strong.num', Math.round(profile.elo)), h('span.muted.num', ` ± ${Math.round(profile.sd)}`)),
    h('div.field', h('span.label', 'Farbe'), segmented([['w', 'Weiss'], ['random', 'Zufall'], ['b', 'Schwarz']], opts.color, (v) => { opts.color = v; }, 'Farbe')),
    h('div.field', h('span.label', 'Gegner'), segmented(Object.entries(CHALLENGE).map(([k, c]) => [k, c.label]), opts.challenge, (v) => { opts.challenge = v; showHint(); }, 'Gegner'), hint,
      h('p.muted', target ? ['Zielt auf deine Schwäche: ', h('strong', MOTIFS[target].title)] : null)),
    h('div.field', h('span.label', 'Bedenkzeit'), segmented(Object.entries(CLOCKS).map(([k, c]) => [k, c[0]]), opts.clock, (v) => { opts.clock = v; }, 'Bedenkzeit')),
    h('button.btn.primary.big', { type: 'button', onclick: async () => {
      await setMeta('settings', { ...settings, ...opts });
      const tc = CLOCKS[opts.clock][1];
      begin({
        id: `g${Date.now()}`, date: Date.now(), challenge: opts.challenge, rated: true,
        color: opts.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : opts.color,
        moves: [], times: [], bots: [], losses: {},
        clock: tc && { inc: tc[1], w: tc[0], b: tc[0] },
      });
    } }, 'Partie starten'),
    !profile.placement && h('button.link', { type: 'button', onclick: async () => { await restartPlacement(); location.reload(); } }, `Rating mit ${PLACEMENT_GAMES} Testspielen genau bestimmen`),
    fileLine(() => location.reload()),
  ));
}

/** Beginnt eine neue Einstufung ab dem heutigen Rating. */
export async function restartPlacement() {
  const profile = await getMeta('profile');
  await setMeta('profile', { ...profile, start: profile.elo, placement: newPlacement(), updated: Date.now() });
}

const QUIET = ['decided', 'good', 'excellent', 'best', 'forced', 'book'];
const START = { p: 8, n: 2, b: 2, r: 2, q: 1 };
/** Geschlagene Figuren und Materialvorsprung aus Sicht von color. */
function captured(chess, color) {
  const left = { w: {}, b: {} };
  for (const row of chess.board()) for (const p of row) if (p) left[p.color][p.type] = (left[p.color][p.type] ?? 0) + 1;
  const gone = [];
  let lead = 0;
  for (const t of ['p', 'n', 'b', 'r', 'q']) {
    const foe = left[other(color)][t] ?? 0;
    for (let i = foe; i < START[t]; i++) gone.push(t);
    lead += ((left[color][t] ?? 0) - foe) * VALUE[t];
  }
  const glyph = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛' };
  return h('span.captured', { 'data-side': other(color) }, gone.map((t) => h('i', glyph[t])), lead > 0 && h('span.num.muted', `+${lead}`));
}

class Game {
  constructor(root, state, profile, settings, weakness, restart) {
    Object.assign(this, { root, state, profile, settings, weakness, restart });
    this.chess = new Chess();
    for (const u of state.moves) this.chess.move(uciToMove(u));
    this.life = new AbortController();
    this.board = new Board({ orientation: state.color, premove: true, onMove: (u) => this.playerMove(u) });
    this.top = h('div.player');
    this.bottom = h('div.player');
    this.moves = h('div.moves', { 'aria-label': 'Züge' });
    this.seen = null; // Anzahl Halbzüge beim Zurückblättern, null = aktuelle Stellung
    this.lastMove = h('div.played', { role: 'status' });
    const nav = (text, label, fn) => h('button.btn', { type: 'button', 'aria-label': label, title: label, onclick: fn }, text);
    this.nav = { back: [nav('«', 'Zum Anfang', () => this.look(0)), nav('‹', 'Zug zurück', () => this.step(-1))], forward: [nav('›', 'Zug vor', () => this.step(1)), nav('»', 'Zur aktuellen Stellung', () => this.look(null))] };
    this.key = (e) => {
      if (e.target.closest('input, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowLeft') this.step(-1); else if (e.key === 'ArrowRight') this.step(1); else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', this.key);
    this.side = h('div.panel-body');
    this.hintArrow = null;
    this.coach = h('div.coach.live', { 'aria-live': 'polite', hidden: true });
    this.state.live ??= {}; // Einordnung deiner Züge während der Partie
    fill(root, h('section.table',
      h('div.board-col', this.top, this.board.el, this.bottom, h('div.controls.play-nav', this.nav.back, this.lastMove, this.nav.forward)),
      h('aside.panel', this.side)));
    this.panel();
    if (!state.moves.length) engine().newGame();
    this.onEngineError = () => fill(this.side, h('p', 'Die Schach-Engine konnte nicht geladen werden. Lade die Seite neu. Falls du die Datei direkt geöffnet hast: Starte sie über „npm start“.'));
    events.addEventListener('engine-error', this.onEngineError);
    this.timer = setInterval(() => this.tick(), 200);
    this.next();
  }

  get myTurn() { return this.chess.turn() === this.state.color; }

  /** Zurückblättern, ohne die Partie zu verändern. */
  look(ply) {
    const n = this.state.moves.length;
    this.seen = ply === null || ply >= n ? null : Math.max(0, ply);
    if (this.seen !== null) this.board.ground.cancelPremove();
    this.render();
  }
  step(d) { this.look((this.seen ?? this.state.moves.length) + d); }

  save() { return setMeta('current', this.state); }

  next() {
    this.turnStart = performance.now();
    this.render();
    if (this.chess.isGameOver()) return this.finish(...this.outcome());
    if (this.myTurn) this.think();
    else this.reply();
  }

  /** Während du nachdenkst, bewertet die Engine die Stellung – das ist der Massstab für deinen Zug. */
  think() {
    this.thinking = new AbortController();
    this.before = engine().analyse(this.chess.fen(), { depth: 14, multipv: 2, signal: this.thinking.signal, partial: true });
    this.before.catch(() => {});
    if (this.seen === null) this.board.playPremove();
  }

  clockLeft(color) {
    const c = this.state.clock;
    if (!c) return null;
    const running = !this.over && this.chess.turn() === color;
    return Math.max(0, c[color] - (running ? (performance.now() - this.turnStart) / 1000 : 0));
  }

  push(uci) {
    const color = this.chess.turn();
    const spent = (performance.now() - this.turnStart) / 1000;
    const move = this.chess.move(uciToMove(uci));
    this.state.moves.push(moveToUci(move));
    this.state.times.push(Math.round(spent * 10) / 10);
    if (this.state.clock) this.state.clock[color] = Math.max(0, this.state.clock[color] - spent) + this.state.clock.inc;
    if (this.settings.sound !== false) sound(this.chess.inCheck() ? 'check' : move.captured ? 'capture' : 'move');
    this.hintArrow = null;
    this.save();
    return move;
  }

  playerMove(uci) {
    if (this.over || !this.myTurn || this.seen !== null) return;
    this.thinking?.abort();
    this.lesson = this.tip = null;
    this.push(uci);
    this.drawCoach();
    this.next();
  }

  async reply() {
    const ply = this.state.moves.length;
    const signal = this.life.signal;
    const fen = this.chess.fen();
    let started = performance.now();
    try {
      let playerWin = 50;
      if (ply > 0) {
        const after = await engine().analyse(fen, { depth: 12, signal });
        playerWin = 100 - after.lines[0].win;
        const last = this.chess.history({ verbose: true }).at(-1);
        let before = await this.before;
        // Schnell gezogen: Dann kam die Engine nicht tief genug für ein faires Urteil.
        if (!before?.lines.length || before.depth < 10) before = await engine().analyse(last.before, { depth: 12, multipv: 2, signal });
        // Buchzüge zählen nicht: Auswendig Gelerntes sagt wenig über die Stärke.
        const inBook = (await openings())[posKey(fen)] !== undefined;
        if (before?.lines[0] && !inBook && relevant(before.lines[0].win)) {
          this.state.losses[ply - 1] = Math.max(0, before.lines[0].win - playerWin);
        }
        if (signal.aborted || this.state.moves.length !== ply) return;
        if (!this.state.placement) {
          this.judge(ply - 1, last, before.lines, after.lines, inBook);
          started = performance.now(); // Kurz stehen lassen, damit du das Urteil siehst
        }
      }
      if (signal.aborted || this.state.moves.length !== ply) return;
      const elo = this.state.opponent ?? botTarget(this.profile, { losses: Object.values(this.state.losses), playerWin, challenge: this.state.challenge, previous: this.state.bots.at(-1) ?? null });
      this.playerWin = playerWin;
      this.botElo = elo;
      this.strips();
      const last = this.chess.history({ verbose: true }).at(-1);
      const uci = await botMove(engine(), fen, elo, { recapture: last?.captured ? last.to : null, signal, profile: this.weakness });
      const wait = 450 + Math.random() * 700 - (performance.now() - started);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (signal.aborted || this.over || this.state.moves.length !== ply) return;
      this.state.bots.push(elo);
      this.push(uci);
      this.next();
    } catch (err) {
      if (!(err instanceof Aborted)) throw err;
    }
  }

  /** Ordnet deinen Zug sofort ein. Die genaue Analyse nach der Partie rechnet tiefer nach. */
  judge(i, move, before, after, book) {
    const winBefore = before[0].win, winAfter = 100 - after[0].win;
    const isBest = before[0].pv[0] === moveToUci(move);
    const loss = isBest ? 0 : Math.max(0, winBefore - winAfter);
    const earlier = this.state.live[i - 2]?.win ?? 50; // deine Chancen vor dem letzten Botzug
    const cls = classify({ fen: move.before, move, lines: before, isBest, loss, winBefore, winAfter, prevLoss: Math.max(0, winBefore - earlier), book });
    const prev = this.chess.history({ verbose: true })[i - 1] ?? null;
    this.lesson = { cls, loss, move, ply: i, ...lesson({ fen: move.before, move, prev, before, after, cls, missed: winAfter >= earlier - 5, phase: phaseOf(move.before, i), ply: i }) };
    if (this.lesson.note) this.lesson.cls = 'decided';
    this.state.live[i] = { cls: this.lesson.cls, win: winAfter };
    this.save();
    this.tip = null;
    this.drawCoach();
    this.render();
  }

  drawCoach() {
    const l = this.lesson, t = this.tip;
    this.coach.hidden = !l && !t;
    if (t) return fill(this.coach, tipBody(t));
    if (!l) return;
    const explainIt = () => {
      this.state.rated = false;
      this.state.help = addHelp(this.state.help, { ply: l.ply, type: 'explain', uci: moveToUci(l.move) });
      l.open = true;
      this.save();
      this.drawCoach();
      this.panel();
    };
    // In gewerteten Partien steht von selbst nur da, was der Zug schon erreicht hat
    const full = l.open || !this.state.rated;
    const more = l.error ? !l.open : !full && !l.note && (l.alt || l.reasons.some((r) => r.ahead));
    fill(this.coach,
      h('div.coach-head', badge(l.cls, CLASSES[l.cls].glyph, CLASSES[l.cls].label), h('strong', CLASSES[l.cls].label), moveChip(l.move)),
      h('p.shout', l.shout),
      l.note && this.state.rated === false && h('p', l.note),
      l.error && l.open ? lessonShort(l, this.state.color) : [!l.error && !l.note && praiseBody(l, full), l.loss >= 1 && impactBar(l.impact)],
      more && h('div.actions', h('button.btn', { type: 'button', onclick: explainIt }, l.error ? 'Erklär mir das' : 'Mehr dazu')),
      more && this.state.rated && h('p.small.muted', 'Das verrät dir, was droht oder geplant ist. Danach zählt die Partie nicht mehr fürs Rating.'));
  }

  outcome() {
    if (this.chess.isCheckmate()) return [this.myTurn ? 0 : 1, 'Schachmatt'];
    if (this.chess.isStalemate()) return [0.5, 'Patt'];
    if (this.chess.isThreefoldRepetition()) return [0.5, 'dreifache Stellungswiederholung'];
    if (this.chess.isInsufficientMaterial()) return [0.5, 'zu wenig Material'];
    return [0.5, '50-Züge-Regel'];
  }

  tick() {
    if (!this.state.clock || this.over) return;
    const c = this.chess.turn();
    if (this.clockLeft(c) <= 0) this.finish(c === this.state.color ? 0 : 1, 'Zeitüberschreitung');
    else this.strips();
  }

  async finish(score, reason) {
    if (this.over) return;
    this.over = true;
    this.seen = null;
    this.thinking?.abort();
    const { losses, live, ...record } = this.state;
    await setMeta('current', null);
    if (this.settings.sound !== false) sound('end');
    // Partien ohne echte Züge nicht speichern
    this.tooShort = this.state.moves.filter((_, i) => (i % 2 === 0 ? 'w' : 'b') === this.state.color).length < 3 && reason !== 'Schachmatt';
    this.result = { score, reason };
    if (!this.tooShort) {
      await putGame({ ...record, score, reason });
      analyseLater(this.state.id);
      this.onProgress = (e) => { if (e.detail.id === this.state.id) this.panel(); };
      for (const t of ['progress', 'reviewed', 'failed']) events.addEventListener(t, this.onProgress);
    }
    this.render();
    this.panel();
  }

  async hint() {
    if (this.state.placement) return;
    this.state.rated = false;
    const res = await engine().analyse(this.chess.fen(), { depth: 14, signal: this.life.signal }).catch(() => null);
    if (!res?.lines.length || !this.myTurn) return;
    this.tip = tip(this.chess.fen(), res.lines[0]);
    this.drawCoach();
    this.state.help = addHelp(this.state.help, { ply: this.state.moves.length, type: 'tip', uci: moveToUci(this.tip.move) });
    this.seen = null;
    this.hintArrow = { uci: res.best, brush: 'blue' };
    this.save();
    this.render();
    this.panel();
  }

  takeback() {
    if (this.state.placement || !this.myTurn || this.state.moves.length < 2) return;
    this.thinking?.abort();
    this.seen = null;
    const n = this.state.moves.length - 2;
    this.state.help = addHelp(undoHelp(this.state.help, n), { ply: n, type: 'takeback', uci: this.state.moves[n] });
    for (let i = 0; i < 2; i++) { this.chess.undo(); this.state.moves.pop(); this.state.times.pop(); delete this.state.losses[this.state.moves.length]; delete this.state.live[this.state.moves.length]; }
    this.state.bots.pop();
    this.state.rated = false;
    this.hintArrow = null;
    this.lesson = this.tip = null;
    this.drawCoach();
    this.save();
    this.panel();
    this.next();
  }

  async offerDraw(btn) {
    const line = terminalLine(this.chess.fen()) ?? (await engine().analyse(this.chess.fen(), { depth: 12, signal: this.life.signal }).catch(() => null))?.lines[0];
    if (!line || this.over || !this.myTurn) return;
    if (this.state.moves.length >= 40 && line.win >= 44) this.finish(0.5, 'Einigung');
    else { btn.textContent = 'Abgelehnt'; btn.disabled = true; setTimeout(() => { btn.textContent = 'Remis anbieten'; btn.disabled = false; }, 2000); }
  }

  strips() {
    const me = this.state.color;
    const row = (el, color, name, rating) => {
      const left = this.clockLeft(color);
      const m = left !== null && `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
      const key = `${name}|${rating}|${m}|${this.chess.fen()}|${this.over}`;
      if (el.dataset.key === key) return;
      el.dataset.key = key;
      fill(el, h('span.name', name), h('span.num.muted', rating), captured(this.chess, color), m && h('span.clock.num', { 'data-active': !this.over && this.chess.turn() === color, 'data-low': left < 30 }, m));
    };
    const bot = this.state.opponent ?? this.botElo ?? this.state.bots.at(-1) ?? botTarget(this.profile, { losses: [], challenge: this.state.challenge });
    row(this.top, other(me), 'Bot', `spielt auf ${bot}`);
    row(this.bottom, me, 'Du', `${Math.round(this.profile.elo)}`);
  }

  render() {
    const moves = this.chess.history({ verbose: true });
    const live = this.seen === null;
    const n = live ? moves.length : this.seen;
    this.board.set({
      fen: live ? this.chess.fen() : moves[n].before, lastMove: this.state.moves[n - 1],
      movable: this.over || !live ? null : this.state.color,
      arrows: live && this.hintArrow ? [this.hintArrow] : [],
      mark: this.state.live[n - 1] ? { square: moves[n - 1].to, cls: this.state.live[n - 1].cls } : null,
    });
    this.board.el.classList.toggle('past', !live);
    this.strips();
    const m = moves[n - 1];
    fill(this.lastMove, m ? [h('strong', m.color === this.state.color ? 'Du' : 'Bot'), moveChip(m)] : h('span.muted', 'Anfang'));
    for (const b of this.nav.back) b.disabled = n === 0;
    for (const b of this.nav.forward) b.disabled = live;
    this.nav.forward[1].classList.toggle('primary', !live);
    moveTable(this.moves, moves, { me: this.state.color, pick: (ply) => this.look(ply), extra: (i) => {
      const cls = this.state.live[i]?.cls;
      return cls && !QUIET.includes(cls) && badge(cls, CLASSES[cls].glyph, CLASSES[cls].label);
    } });
    markPly(this.moves, n);
  }

  async panel() {
    if (!this.over) {
      const confirmResign = (e) => {
        const b = e.currentTarget;
        if (b.dataset.sure) return this.finish(0, 'Aufgabe');
        b.dataset.sure = '1'; b.textContent = 'Wirklich aufgeben?';
        setTimeout(() => { delete b.dataset.sure; b.textContent = 'Aufgeben'; }, 3000);
      };
      fill(this.side, this.coach, this.moves,
        h('div.actions',
          !this.state.placement && [h('button.btn', { type: 'button', onclick: () => this.takeback() }, 'Zurücknehmen'),
            h('button.btn', { type: 'button', onclick: () => this.hint() }, 'Tipp')],
          h('button.btn', { type: 'button', onclick: (e) => this.offerDraw(e.currentTarget) }, 'Remis anbieten'),
          h('button.btn', { type: 'button', onclick: confirmResign }, 'Aufgeben')),
        h('p.small.muted', this.state.placement ? 'Testspiel für dein Rating.' : this.state.rated ? 'Mit Tipp oder Zurücknehmen zählt die Partie nicht fürs Rating.' : 'Zählt nicht fürs Rating.'));
      return;
    }
    const { score, reason } = this.result;
    const saved = this.tooShort ? null : await getGame(this.state.id);
    const p = progressOf(this.state.id) ?? 0;
    const profile = saved?.placement && await getMeta('profile');
    if (profile) { this.profile = profile; this.strips(); }
    const placed = profile?.placement?.id === saved?.placement && profile?.placement?.done;
    const change = saved?.rating && Math.round(saved.rating.after) - Math.round(saved.rating.before);
    fill(this.side,
      h('div.result', h('h2', score === 1 ? 'Gewonnen' : score === 0 ? 'Verloren' : 'Remis'), h('p.muted', reason)),
      placed ? h('div.panel-body', h('p.lead.num', 'Dein Rating: ', h('strong', Math.round(profile.elo)), h('span.muted', ` ± ${Math.round(profile.sd)}`)),
        h('p', 'Einstufung fertig. Ab jetzt spielt der Bot etwas stärker als du und zielt auf deine Schwächen.'),
        h('div.actions', h('a.btn', { href: '#/fortschritt' }, 'Deine Fehler ansehen'), h('a.btn', { href: '#/training' }, 'Trainieren')))
      : saved?.placement && saved.review ? h('p.lead.num', `Bisher geschätzt: ${Math.round(saved.rating?.after ?? profile.elo)}`)
      : saved?.review && h('p.lead.num', saved.rating ? [`Rating ${Math.round(saved.rating.after)} `, h('span.muted', `(${change > 0 ? '+' : change < 0 ? '−' : '±'}${Math.abs(change)})`)] : 'Ungewertete Partie'),
      this.tooShort ? h('p.muted', 'Zu kurz für eine Analyse, die Partie wird nicht gespeichert.')
        : saved?.review ? h('a.btn.primary.big', { href: `#/partie/${this.state.id}` }, 'Analyse ansehen')
          : h('div', h('progress', { max: 1, value: p, 'aria-label': 'Analyse' }), h('p.small.muted.num', `Analyse läuft, ${Math.round(p * 100)} %`)),
      h('button.btn.big', { type: 'button', onclick: this.restart }, this.state.placement && !placed ? 'Nächstes Testspiel' : 'Neue Partie'),
      this.moves);
    markPly(this.moves, this.seen ?? this.state.moves.length);
  }

  destroy() {
    this.life.abort();
    this.thinking?.abort();
    clearInterval(this.timer);
    document.removeEventListener('keydown', this.key);
    events.removeEventListener('engine-error', this.onEngineError);
    if (this.onProgress) for (const t of ['progress', 'reviewed', 'failed']) events.removeEventListener(t, this.onProgress);
    this.board.destroy();
  }
}

