// Züge und Stellungen zum Anschauen: Figur und Felder statt Notation wie „Sh3+“.
import { fill, h, s } from './ui.js';
import { PIECE, moveWords } from './util.js';

const ROLE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const SIDE = { w: 'white', b: 'black' };

/** Kleines Figurenbild. */
export const icon = (type, color) => h('span.pc.cg-wrap', { 'aria-hidden': 'true' }, h(`piece.${ROLE[type]}.${SIDE[color]}`));

/** Ein Zug als Bild: Figur, von → nach, geschlagene Figur, Schach. */
export function moveChip(m) {
  const castle = /^O-O/.test(m.san);
  return h('span.chip',
    icon(m.piece, m.color),
    h('span.sr', moveWords(m)),
    h('span.squares', { 'aria-hidden': 'true' }, castle ? 'Rochade' : `${m.from} → ${m.to}`),
    m.captured && h('span.takes', { title: `schlägt ${PIECE[m.captured].akkName}` }, '×', icon(m.captured, m.color === 'w' ? 'b' : 'w'), h('span.sr', ` schlägt ${PIECE[m.captured].akkName}`)),
    m.promotion && h('span.takes', '=', icon(m.promotion, m.color)),
    /#$/.test(m.san) ? h('span.check', 'Matt') : /\+$/.test(m.san) && h('span.check', 'Schach'));
}

/**
 * Zugliste mit einer Spalte je Seite.
 * @param moves Züge von chess.js
 * @param pick wird mit der Anzahl gespielter Halbzüge aufgerufen
 */
export function moveTable(el, moves, { me, pick, extra }) {
  const head = (c) => h('span.who', c === me ? 'Du' : 'Bot');
  fill(el, h('span.who'), head('w'), head('b'), moves.map((m, i) => [
    i % 2 === 0 && h('span.no.num', `${i / 2 + 1}.`),
    h('button.mv', { type: 'button', 'data-ply': i + 1, onclick: () => pick(i + 1) }, moveChip(m), extra?.(i)),
  ]));
}

/** Hebt den Zug hervor und holt ihn in der Liste ins Bild. */
export function markPly(el, ply) {
  let found = false;
  for (const b of el.querySelectorAll('.mv')) {
    const on = Number(b.dataset.ply) === ply;
    b.toggleAttribute('data-current', on);
    if (on) { found = true; el.scrollTop = b.offsetTop - el.clientHeight / 2; }
  }
  if (!found) el.scrollTop = 0;
}

/** Stehendes kleines Brett mit Pfeilen. arrows: [{uci, kind: 'bad' | 'good'}] */
export function miniBoard({ fen, orientation = 'w', arrows = [], label }) {
  const flip = orientation === 'b';
  const at = (sq) => { const x = sq.charCodeAt(0) - 97, y = 8 - Number(sq[1]); return flip ? [7 - x, 7 - y] : [x, y]; };
  const pieces = [];
  fen.split(' ')[0].split('/').forEach((row, r) => {
    let file = 0;
    for (const c of row) {
      if (/\d/.test(c)) { file += Number(c); continue; }
      const [x, y] = at(`${'abcdefgh'[file++]}${8 - r}`);
      pieces.push(h(`piece.${ROLE[c.toLowerCase()]}.${c === c.toLowerCase() ? 'black' : 'white'}`, { style: { left: `${x * 12.5}%`, top: `${y * 12.5}%` } }));
    }
  });
  const lines = arrows.map(({ uci, kind }) => {
    const [x1, y1] = at(uci.slice(0, 2)), [x2, y2] = at(uci.slice(2, 4));
    const len = Math.hypot(x2 - x1, y2 - y1), dx = (x2 - x1) / len, dy = (y2 - y1) / len;
    const [ex, ey] = [x2 + 0.5 + dx * 0.15, y2 + 0.5 + dy * 0.15], [bx, by] = [ex - dx * 0.5, ey - dy * 0.5];
    return s('g', { class: `arrow ${kind}` },
      s('line', { x1: x1 + 0.5, y1: y1 + 0.5, x2: bx, y2: by }),
      s('path', { d: `M${ex} ${ey}L${bx - dy * 0.32} ${by + dx * 0.32}L${bx + dy * 0.32} ${by - dx * 0.32}Z` }));
  });
  return h('div.mini.cg-wrap', { role: 'img', 'aria-label': label ?? 'Stellung' }, pieces, s('svg', { viewBox: '0 0 8 8' }, lines));
}
