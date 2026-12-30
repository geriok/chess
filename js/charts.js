import { CLASSES, SERIOUS } from './analysis.js';
import { fmtWhen, h, outcome, s } from './ui.js';

/** Liniendiagramm mit Fadenkreuz. points: [{y, label, cls?}] */
function lineChart({ points, min, max, ticks, baseline, height, label, onPick, area }) {
  const W = Math.min(600, innerWidth - 32), H = height, L = 34, R = 10, T = 10, B = 8;
  const x = (i) => L + (points.length < 2 ? 0.5 : i / (points.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.y).toFixed(1)}`).join('');
  const cross = s('line', { class: 'cross', y1: T, y2: H - B, visibility: 'hidden' });
  const dot = s('circle', { class: 'dot', r: 4.5, visibility: 'hidden' });
  const now = s('line', { class: 'now', y1: T, y2: H - B, visibility: 'hidden' });
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label },
    ticks.map((t) => [s('line', { class: t === baseline ? 'grid base' : 'grid', x1: L, x2: W - R, y1: y(t), y2: y(t) }), s('text', { x: L - 6, y: y(t) + 4, 'text-anchor': 'end' }, String(t))]),
    area && s('path', { class: 'area', d: `${path}L${x(points.length - 1)} ${y(baseline)}L${x(0)} ${y(baseline)}Z` }),
    now, s('path', { class: 'line', d: path }),
    points.map((p, i) => (p.cls || p.dot) && s('circle', { class: 'mark', r: 4.5, cx: x(i), cy: y(p.y), style: { fill: p.cls ? `var(--c-${p.cls})` : 'var(--accent)' } })),
    cross, dot);
  const tip = h('div.tooltip', { hidden: true });
  const el = h('div.chart', svg, tip);
  const index = (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    return Math.max(0, Math.min(points.length - 1, Math.round(((px - L) / (W - L - R)) * (points.length - 1))));
  };
  const hide = () => { tip.hidden = true; for (const m of [cross, dot]) m.setAttribute('visibility', 'hidden'); };
  svg.addEventListener('pointermove', (e) => {
    const i = index(e);
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
    dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(points[i].y));
    for (const m of [cross, dot]) m.setAttribute('visibility', 'visible');
    tip.textContent = points[i].label;
    tip.hidden = false;
    const f = x(i) / W;
    tip.style.left = `${f * 100}%`;
    tip.style.transform = `translateX(${-f * 100}%)`;
  });
  svg.addEventListener('pointerleave', hide);
  if (onPick) { svg.classList.add('pick'); svg.addEventListener('click', (e) => onPick(index(e))); }
  return { el, select: (i) => {
    now.setAttribute('visibility', i === null ? 'hidden' : 'visible');
    if (i !== null) { now.setAttribute('x1', x(i)); now.setAttribute('x2', x(i)); }
  } };
}

/** Verlauf deiner Gewinnchance; Punkte markieren deine groben Fehler. */
export function winChart(plies, me, onPick) {
  const points = [{ y: 50, label: 'Start' }, ...plies.map((p, i) => {
    const win = p.color === me ? p.winAfter : 100 - p.winAfter;
    const bad = p.color === me && SERIOUS.includes(p.cls);
    return { y: win, cls: bad ? p.cls : null, label: `Zug ${Math.floor(i / 2) + 1}, ${p.color === me ? 'du' : 'Bot'}: ${Math.round(win)} %${bad ? `, ${CLASSES[p.cls].label}` : ''}` };
  })];
  const chart = lineChart({ points, min: 0, max: 100, ticks: [0, 50, 100], baseline: 50, height: 130, area: true, onPick, label: 'Deine Gewinnchance im Verlauf der Partie' });
  chart.el.prepend(h('p.small.muted', 'Deine Gewinnchance in %'));
  return chart;
}

export function ratingChart(games, start) {
  const points = [{ y: start, label: `Start: ${Math.round(start)}` }, ...games.map((g) => ({ dot: games.length <= 40, y: g.rating.after, label: `${fmtWhen(g.date)}: ${outcome(g)}, ${Math.round(g.rating.after)}` }))];
  const ys = points.map((p) => p.y);
  const step = Math.max(...ys) - Math.min(...ys) > 400 ? 200 : 100;
  const min = Math.floor((Math.min(...ys) - 20) / step) * step, max = Math.ceil((Math.max(...ys) + 20) / step) * step;
  const ticks = [];
  for (let t = min; t <= max; t += step) ticks.push(t);
  return lineChart({ points, min, max, ticks, height: 190, onPick: (i) => { if (i) location.hash = `#/partie/${games[i - 1].id}`; }, label: 'Verlauf deines Ratings' }).el;
}
