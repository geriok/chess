import { analyseLater, removeGame } from '../services.js';
import { allGames } from '../store.js';
import { fill, fmtDate, h, pct } from '../ui.js';
import { ERRORS } from '../analysis.js';
import { ownPlies } from '../stats.js';

export async function gamesView(root) {
  const games = (await allGames()).reverse();
  if (!games.length) {
    fill(root, h('section.narrow', h('h1', 'Partien'), h('p.muted', 'Noch keine Partie gespielt. Nach dem Spiel erscheint sie hier mit Analyse.'), h('a.btn.primary', { href: '#/' }, 'Partie starten')));
    return;
  }
  const row = (g) => {
    if (!g.review) analyseLater(g.id);
    const errors = ownPlies(g).filter((p) => ERRORS.includes(p.cls) && p.cls !== 'inaccuracy').length;
    const change = g.rating && Math.round(g.rating.after) - Math.round(g.rating.before);
    const del = (e) => {
      const b = e.currentTarget;
      if (b.dataset.sure) return removeGame(g.id).then(() => gamesView(root));
      b.dataset.sure = '1'; b.textContent = 'Sicher?';
      setTimeout(() => { delete b.dataset.sure; b.textContent = 'Löschen'; }, 3000);
    };
    return h('li.game-row',
      h('a', { href: `#/partie/${g.id}` },
        h('span.outcome', { 'data-score': g.score }, g.score === 1 ? 'Sieg' : g.score === 0 ? 'Niederlage' : 'Remis'),
        h('span.game-main', h('span', g.review?.opening ? g.review.opening.replace(/^\S+ /, '') : 'Partie'),
          h('span.small.muted', `${fmtDate(g.date)} · ${g.color === 'w' ? 'Weiss' : 'Schwarz'} · ${Math.ceil(g.moves.length / 2)} Züge`)),
        h('span.num.game-stats', g.review ? `${pct(g.review[g.color].accuracy)} genau` : 'wird analysiert',
          h('span.small.muted', g.review ? `${errors} Fehler${change ? ` · ${change > 0 ? '+' : '−'}${Math.abs(change)}` : ''}` : ''))),
      h('button.link', { type: 'button', onclick: del }, 'Löschen'));
  };
  fill(root, h('section.wide', h('h1', 'Partien'), h('ul.games', games.map(row))));
}
