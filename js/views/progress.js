import { ratingChart } from '../charts.js';
import { HABITS, MOTIFS } from '../motifs.js';
import { errorSummary, openingSummary, phaseSummary } from '../stats.js';
import { allGames, clearAll, exportAll, getMeta, importData, setMeta } from '../store.js';
import { fill, fmtWhen, h, outcome, pct, segmented } from '../ui.js';
import { describe } from '../analysis.js';
import { miniBoard, moveChip } from '../moves.js';
import { mean } from '../util.js';
import { errorArrows, legend } from './review.js';
import { PLACEMENT_GAMES, inPlacement } from '../placement.js';
import { disconnect, supported } from '../filesync.js';
import { disconnectGithub } from '../githubsync.js';
import { githubSection } from './github.js';
import { fileLine } from './file.js';
import { restartPlacement } from './play.js';

const PHASES = { opening: 'Eröffnung', middlegame: 'Mittelspiel', endgame: 'Endspiel' };

export async function progressView(root) {
  const [games, profile, settings] = await Promise.all([allGames(), getMeta('profile'), getMeta('settings')]);
  const reviewed = games.filter((g) => g.review);
  const reload = () => progressView(root);
  if (!reviewed.length) {
    fill(root, h('section.narrow', h('h1', 'Fortschritt'),
      h('p.muted', 'Nach deiner ersten analysierten Partie siehst du hier dein Rating, deine häufigsten Fehler und woran du arbeiten solltest.'),
      h('a.btn.primary', { href: '#/' }, 'Partie starten')), dataSection(settings, profile, reload));
    return;
  }
  const rated = reviewed.filter((g) => g.rating);
  const recent = reviewed.slice(-10), older = reviewed.slice(-20, -10);
  const acc = (gs) => mean(gs.map((g) => g.review[g.color].accuracy));
  const errors = errorSummary(games);
  const phases = phaseSummary(games);
  const known = Object.entries(phases).filter(([, p]) => p.accuracy !== null);
  const weakest = known.length > 1 && known.reduce((a, b) => (b[1].accuracy < a[1].accuracy ? b : a))[0];
  const tally = [1, 0.5, 0].map((x) => games.filter((g) => g.score === x).length);
  const tile = (label, value, note) => h('div.tile', h('span.label', label), h('span.value.num', value), h('span.small.muted', note));

  fill(root, h('section.wide',
    h('h1', 'Fortschritt'),
    h('div.tiles',
      tile('Rating', Math.round(profile.elo), inPlacement(profile) ? 'vorläufig, Einstufung läuft' : `± ${Math.round(profile.sd)}`),
      tile('Genauigkeit', pct(acc(recent)), older.length ? `davor ${pct(acc(older))}` : `letzte ${recent.length === 1 ? 'Partie' : `${recent.length} Partien`}`),
      tile('Bilanz', tally.join(' / '), 'Siege / Remis / Niederlagen')),
    rated.length > 1 && h('div', h('h2', 'Rating-Verlauf'), h('p.small.muted', 'Tippe auf einen Punkt, um die Partie zu öffnen.'), ratingChart(rated, rated[0].rating.before)),

    h('h2', 'Deine häufigsten Fehler'),
    errors.motifs.length ? [
      h('div.errors', errors.motifs.slice(0, 4).map((m, i) => errorRow(m, MOTIFS[m.key], errors.motifs[0].share, i === 0))),
      errors.motifs.length > 4 && h('details.more', h('summary', `${errors.motifs.length - 4} weitere`), h('div.errors', errors.motifs.slice(4).map((m) => errorRow(m, MOTIFS[m.key], errors.motifs[0].share)))),
      errors.habits.length > 0 && h('div.errors', errors.habits.map((m) => errorRow(m, HABITS[m.key]))),
    ] : h('p.muted', 'Noch keine nennenswerten Fehler gefunden.'),

    h('h2', 'Wo in der Partie?'),
    h('div.tiles', Object.entries(PHASES).map(([k, label]) => tile(label, pct(phases[k].accuracy), k === weakest ? 'schwächster Teil' : phases[k].games ? 'genau' : 'noch keine Daten'))),

    h('details.more', h('summary', 'Eröffnungen'), h('ul.plain', openingSummary(games).slice(0, 10).map((o) => h('li', h('span', o.name),
      h('span.small.muted.num', `${o.color === 'w' ? 'Weiss' : 'Schwarz'} · ${o.games} ${o.games === 1 ? 'Partie' : 'Partien'} · ${pct(o.accuracy)} genau`))))),
  ), dataSection(settings, profile, reload));
}

/** Ein Fehlermuster. Die Bretter entstehen erst beim Aufklappen. */
function errorRow(m, info, top, open = false) {
  const trend = m.trend === null || Math.abs(m.trend) < 0.15 ? null : m.trend < 0 ? 'wird seltener' : 'wird häufiger';
  const body = h('div.error-body');
  const build = () => {
    if (body.childNodes.length) return;
    fill(body, h('p', info.tip), legend(), h('div.examples', { tabindex: 0, 'aria-label': 'Beispiele aus deinen Partien' }, m.examples.slice(0, 6).map(example)),
      h('a.btn.primary', { href: `#/training/${m.key}` }, 'Das üben'));
  };
  if (open) build();
  return h('details.error', { open, ontoggle: (e) => e.target.open && build() },
    h('summary',
      h('span.error-title', info.title),
      h('span.small.muted.num', `${m.count}×${trend ? ` · ${trend}` : ''}`),
      top && h('span.share', { title: `${Math.round(m.share * 100)} % deiner verlorenen Gewinnchancen` }, h('span', { style: { width: `${Math.max(2, (m.share / top) * 100)}%` } }))),
    body);
}

/** Ein Fehler mit Bild: wann, in welcher Partie, was gespielt wurde und was besser war. */
function example(p) {
  const { game } = p;
  const d = describe(game, p.ply);
  return h('a.example', { href: `#/partie/${game.id}/${p.ply}` },
    miniBoard({ fen: d.fen, orientation: game.color, arrows: errorArrows(d) }),
    h('strong.num', fmtWhen(game.date)),
    h('span.small.muted.num', `Zug ${Math.floor(p.ply / 2) + 1} · ${outcome(game)}`),
    h('span.pair', h('span', 'Du'), moveChip(d.move)),
    d.best && h('span.pair', h('span', 'Besser'), moveChip(d.best)));
}

function dataSection(settings, profile, reload) {
  const status = h('p.small.muted', { role: 'status' });
  const file = h('input', { type: 'file', accept: 'application/json', hidden: true, onchange: async () => {
    try { await importData(JSON.parse(await file.files[0].text())); reload(); }
    catch (e) { status.textContent = `Import fehlgeschlagen: ${e instanceof SyntaxError ? 'Die Datei ist keine gültige Speicherdatei.' : e.message}`; }
  } });
  const save = async () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(await exportAll())], { type: 'application/json' }));
    h('a', { href: url, download: `schach-${new Date().toISOString().slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const reset = async (e) => {
    const b = e.currentTarget;
    if (b.dataset.sure) { await disconnect(); await disconnectGithub(); await clearAll(); return reload(); }
    b.dataset.sure = '1'; b.textContent = 'Wirklich alles löschen?';
    setTimeout(() => { delete b.dataset.sure; b.textContent = 'Alles löschen'; }, 4000);
  };
  return h('section.wide.data-section',
    h('h2', 'Speichern'),
    githubSection(reload),
    h('details.more', h('summary', 'Mehr: Datei, Ton, neu einstufen'), h('div.panel-body',
    supported && fileLine(reload),
    h('div.actions',
      h('button.btn', { type: 'button', onclick: save }, 'Kopie herunterladen'),
      h('button.btn', { type: 'button', onclick: () => file.click() }, 'Kopie laden'),
      h('button.btn', { type: 'button', onclick: reset }, 'Alles löschen'),
      profile && !inPlacement(profile) && h('button.btn', { type: 'button', onclick: async () => { await restartPlacement(); location.hash = '#/'; } }, `Neu einstufen (${PLACEMENT_GAMES} Testspiele)`)),
    file, status,
    h('div.field', h('span.label', 'Zugton'), segmented([['on', 'An'], ['off', 'Aus']], settings?.sound === false ? 'off' : 'on', async (v) => setMeta('settings', { ...(await getMeta('settings')), sound: v === 'on' }), 'Zugton')))));
}
