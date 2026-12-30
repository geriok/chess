import { Chessground } from '../vendor/chessground/chessground.min.js';
import { Chess } from '../vendor/chessjs/chess.js';
import { h, fill } from './ui.js';
import { PIECE } from './util.js';
import { CLASSES } from './analysis.js';

const color = (c) => (c === 'w' ? 'white' : 'black');
const ROLE = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' };

/** Brett mit legalen Zügen, Umwandlungsauswahl, Pfeilen und Zug-Abzeichen. */
export class Board {
  constructor({ orientation = 'w', onMove, premove = false }) {
    this.onMove = onMove;
    this.wrap = h('div.board');
    this.promo = h('div.promo', { hidden: true });
    this.el = h('div.board-box', this.wrap, this.promo);
    this.orientation = orientation;
    this.ground = Chessground(this.wrap, {
      orientation: color(orientation),
      animation: { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180 },
      movable: { free: false, showDests: true, events: { after: (from, to, meta) => this.#after(from, to, meta) } },
      premovable: { enabled: premove },
      drawable: { enabled: true, eraseOnClick: true },
    });
    this.resize = new ResizeObserver(() => { if (this.wrap.clientWidth) this.ground.redrawAll(); });
    this.resize.observe(this.wrap);
  }

  /** movable: 'w' | 'b' | 'both' | null */
  set({ fen, lastMove, movable = null, orientation, arrows = [], mark = null }) {
    this.fen = fen;
    this.promo.hidden = true;
    const chess = new Chess(fen);
    this.chess = chess;
    const dests = new Map();
    const active = movable === 'both' || movable === chess.turn();
    if (active) for (const m of chess.moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) ?? []), m.to]);
    if (orientation) this.orientation = orientation;
    const shapes = arrows.map((a) => ({ orig: a.uci.slice(0, 2), dest: a.uci.slice(2, 4), brush: a.brush ?? 'green' }));
    if (mark) shapes.push({ orig: mark.square, label: { text: CLASSES[mark.cls].glyph, fill: getComputedStyle(document.documentElement).getPropertyValue(`--c-${mark.cls}`).trim() } });
    this.ground.set({
      fen,
      orientation: color(this.orientation),
      turnColor: color(chess.turn()),
      check: chess.inCheck(),
      lastMove: lastMove ? [lastMove.slice(0, 2), lastMove.slice(2, 4)] : undefined,
      movable: { color: movable === 'both' ? color(chess.turn()) : movable ? color(movable) : undefined, dests },
    });
    // Masse können aus der Zeit vor dem Einhängen ins Dokument stammen
    this.ground.state.dom.bounds.clear();
    this.ground.setAutoShapes(shapes);
  }

  #after(from, to, meta) {
    const options = this.chess.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
    if (!options.length) return;
    if (!options[0].promotion) return this.onMove(from + to);
    if (meta?.premove) return this.onMove(`${from}${to}q`);
    const c = color(this.chess.turn());
    fill(this.promo, h('div.promo-card', { role: 'dialog', 'aria-label': 'Umwandeln in' },
      ['q', 'r', 'b', 'n'].map((p) => h('button.promo-piece.cg-wrap', { type: 'button', 'aria-label': PIECE[p].name, onclick: () => { this.promo.hidden = true; this.onMove(from + to + p); } }, h(`piece.${ROLE[p]}.${c}`)))));
    this.promo.hidden = false;
    this.promo.onclick = (e) => { if (e.target === this.promo) this.set({ fen: this.fen, movable: this.chess.turn() }); };
  }

  playPremove() { return this.ground.playPremove(); }
  destroy() {
    this.resize.disconnect();
    this.ground.setAutoShapes([]); // sonst zeichnet ein ausstehender Frame Pfeile auf ein Brett ohne Grösse
    this.ground.destroy();
  }
}

/** Bewertungsbalken; win = Gewinnchance von Weiss in Prozent. */
export function evalBar() {
  const inner = h('div.evalbar-white');
  const label = h('span.evalbar-text');
  const el = h('div.evalbar', { 'aria-hidden': 'true' }, inner, label);
  el.update = (win, text, orientation) => {
    inner.style.height = `${win}%`;
    el.classList.toggle('flipped', orientation === 'b');
    label.textContent = text;
  };
  return el;
}
