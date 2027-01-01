// Anzeige der Lektionen aus coach.js, genutzt im Spiel und in der Analyse.
import { h } from './ui.js';
import { MOTIFS } from './motifs.js';
import { miniBoard, moveChip } from './moves.js';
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

const sentence = (t) => `${t[0].toUpperCase()}${t.slice(1)}.`;
/** Gründe als kurze Liste. */
export const reasonList = (reasons) => reasons.length > 0 && h('ul.reasons', reasons.map((r) => h('li', sentence(r.text))));
const question = (s, label) => h('div.question', h('span.small.muted', label), h('strong', s.q), h('span', s.a));
const betterLine = (label, move, idea) => h('p.better', h('strong', label), moveChip(move), h('span.muted', idea.replace(moveWords(move), '').trim()));

/** Alle Fragen zur Stellung, die entscheidende hervorgehoben. */
const thinkList = (l) => h('ol.think', l.steps.map((s) => h('li', { 'data-key': s.key }, h('strong', s.q), h('span', s.a), s.key && h('span.key-note.small', 'Das war hier die entscheidende Frage.'))));

/** Die ausführliche Erklärung eines Fehlers, für die Analyse. */
export const lessonBody = (l) => [
  h('h3', MOTIFS[l.motif].title),
  h('p', l.text),
  impactBar(l.impact),
  l.bill && bill(l.bill),
  l.best && betterLine('Besser', l.best, l.idea),
  h('h3', 'So denkst du in der Stellung'),
  thinkList(l),
];

/** Dasselbe im Spiel: erst das Wichtigste, der Rest zum Aufklappen. */
export function lessonShort(l, orientation) {
  const key = l.steps.find((s) => s.key);
  const arrows = [{ uci: l.move.from + l.move.to, kind: 'bad' }, ...(l.best ? [{ uci: l.best.from + l.best.to, kind: 'good' }] : [])];
  return [
    h('div.why', miniBoard({ fen: l.move.before, orientation, arrows, label: 'Stellung vor deinem Zug' }),
      h('div.why-text', h('strong', MOTIFS[l.motif].title), h('span', l.text), l.best && betterLine('Besser', l.best, l.idea))),
    impactBar(l.impact),
    key && question(key, 'Diese Frage hätte geholfen'),
    h('details.more', h('summary', 'Mehr Details'), h('div.panel-body', l.bill && bill(l.bill), thinkList(l))),
  ];
}

/** Warum ein Zug gut war. Mit ahead = false fehlt alles, was den weiteren Plan verrät. */
export function praiseBody(l, ahead = true) {
  const reasons = l.reasons.filter((r) => ahead || !r.ahead);
  return [
    reasons.length > 0 && [h('strong', 'Warum gut'), reasonList(reasons)],
    ahead && l.alt && betterLine('Noch besser', l.alt.move, l.alt.idea),
  ];
}

export const tipBody = (t) => [
  h('div.coach-head', h('strong', 'Tipp'), moveChip(t.move)),
  h('strong', 'Warum'), reasonList(t.reasons.length ? t.reasons : [{ text: 'ist hier einfach am genauesten' }]),
  question(t.step, 'So kommst du selbst darauf'),
  h('p.small.muted.num', `Gewinnchance damit: ${Math.round(t.win)} %`),
];
