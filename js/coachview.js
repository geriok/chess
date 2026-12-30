// Anzeige der Lektionen aus coach.js, genutzt im Spiel und in der Analyse.
import { h } from './ui.js';
import { MOTIFS } from './motifs.js';
import { moveChip } from './moves.js';
import { pieces } from './coach.js';
import { moveWords } from './util.js';

const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');

/** Gewinnchance vorher und nachher als Balken. */
export function impactBar({ before, after, evalBefore, evalAfter }) {
  const a = Math.round(before), b = Math.round(after);
  return h('div.impact',
    h('div.impact-row', h('span', 'Gewinnchance'), h('strong.num', a === b ? `${a} %` : `${a} % → ${b} %`)),
    h('div.impact-bar', { 'aria-hidden': 'true' }, h('span.kept', { style: { width: `${b}%` } }), h('span.gone', { style: { width: `${Math.max(0, a - b)}%` } })),
    h('div.impact-row.small.muted', h('span', 'Bewertung in Bauern'), h('span.num', evalBefore === evalAfter ? evalAfter : `${evalBefore} → ${evalAfter}`)));
}

function bill({ played, better }) {
  const row = (label, x) => h('tr', h('th', { scope: 'row' }, label), h('td', pieces(x.gave)), h('td', pieces(x.got)), h('td.num', h('strong', signed(x.net))));
  return h('div.scroll', h('table.bill',
    h('thead', h('tr', h('td'), h('th', { scope: 'col' }, 'Du gibst'), h('th', { scope: 'col' }, 'Du bekommst'), h('th.num', { scope: 'col' }, 'Bilanz'))),
    h('tbody', row('Dein Zug', played), row('Besser', better))));
}

/** Die ausführliche Erklärung eines Fehlers. */
export const lessonBody = (l) => [
  h('h3', MOTIFS[l.motif].title),
  h('p', l.text),
  impactBar(l.impact),
  l.bill && bill(l.bill),
  l.best && h('p.better', h('strong', 'Besser'), moveChip(l.best), h('span.muted', l.idea.replace(moveWords(l.best), '').trim())),
  h('h3', 'So denkst du in der Stellung'),
  h('ol.think', l.steps.map((s) => h('li', { 'data-key': s.key }, h('strong', s.q), h('span', s.a), s.key && h('span.key-note.small', 'Das war hier die entscheidende Frage.')))),
];
