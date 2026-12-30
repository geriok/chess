import { ratingChart } from '../charts.js';
import { HABITS, MOTIFS } from '../motifs.js';
import { errorSummary, openingSummary, phaseSummary } from '../stats.js';
import { allGames, clearAll, exportAll, getMeta, importData, setMeta } from '../store.js';
import { fill, fmtDate, h, pct, segmented } from '../ui.js';
import { deSan, mean } from '../util.js';
import { PLACEMENT_GAMES, inPlacement } from '../placement.js';
import { disconnect } from '../filesync.js';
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
    rated.length > 1 && h('div', h('h2', 'Rating'), ratingChart(rated, rated[0].rating.before)),

    h('h2', 'Deine häufigsten Fehler'),
    errors.motifs.length ? [
      h('p.muted', `Aus ${errors.games} ${errors.games === 1 ? 'Partie' : 'Partien'}, sortiert danach, wie viel Gewinnchance sie dich insgesamt gekostet haben.`),
      h('div.errors', errors.motifs.map((m, i) => errorRow(m, MOTIFS[m.key], i === 0))),
    ] : h('p.muted', 'Noch keine nennenswerten Fehler gefunden.'),

    errors.habits.length > 0 && [h('h2', 'Gewohnheiten'), h('div.errors', errors.habits.map((m) => errorRow(m, HABITS[m.key], false)))],

    h('h2', 'Partiephasen'),
    h('div.tiles', Object.entries(PHASES).map(([k, label]) => tile(label, pct(phases[k].accuracy), k === weakest ? 'hier verlierst du am meisten' : phases[k].games ? `${phases[k].games} ${phases[k].games === 1 ? 'Partie' : 'Partien'}` : 'noch keine Daten'))),

    h('h2', 'Eröffnungen'),
    h('div.scroll', h('table.data',
      h('thead', h('tr', ['Eröffnung', 'Farbe', 'Partien', 'Punkte', 'Genauigkeit'].map((t, i) => h('th', { scope: 'col', class: i > 1 ? 'num' : undefined }, t)))),
      h('tbody', openingSummary(games).slice(0, 10).map((o) => h('tr', h('td', o.name), h('td', o.color === 'w' ? 'Weiss' : 'Schwarz'), h('td.num', o.games), h('td.num', `${Math.round((o.score / o.games) * 100)} %`), h('td.num', pct(o.accuracy))))))),
  ), dataSection(settings, profile, reload));
}

function errorRow(m, info, open) {
  const trend = m.trend === null || Math.abs(m.trend) < 0.15 ? null : m.trend < 0 ? 'wird seltener' : 'wird häufiger';
  return h('details.error', { open },
    h('summary',
      h('span.error-title', info.title),
      h('span.small.muted.num', `${m.count}×${trend ? ` · ${trend}` : ''}`),
      h('span.share', { title: `${Math.round(m.share * 100)} % deiner verlorenen Gewinnchancen` }, h('span', { style: { width: `${Math.max(2, m.share * 100)}%` } })),
      h('span.num.share-text', `${Math.round(m.share * 100)} %`)),
    h('div.error-body',
      h('p', info.tip),
      h('div.examples', m.examples.slice(0, 4).map((p) => h('a.btn', { href: `#/partie/${p.game.id}/${p.ply}` },
        `${Math.floor(p.ply / 2) + 1}${p.ply % 2 ? '…' : '.'} ${deSan(p.san)}, ${fmtDate(p.game.date)}`))),
      h('a.btn.primary', { href: `#/training/${m.key}` }, 'Das üben')));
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
    h('h2', 'Speichern und Ton'),
    h('p.muted', 'Rating, Partien, Fehler und Training. Beim Laden kommt der Inhalt der Datei zu deinem Stand dazu, es geht nichts verloren.'),
    githubSection(reload),
    fileLine(reload),
    h('div.actions',
      h('button.btn', { type: 'button', onclick: save }, 'Kopie herunterladen'),
      h('button.btn', { type: 'button', onclick: () => file.click() }, 'Kopie laden'),
      h('button.btn', { type: 'button', onclick: reset }, 'Alles löschen'),
      profile && !inPlacement(profile) && h('button.btn', { type: 'button', onclick: async () => { await restartPlacement(); location.hash = '#/'; } }, `Neu einstufen (${PLACEMENT_GAMES} Testspiele)`)),
    file, status,
    h('div.field', h('span.label', 'Zugton'), segmented([['on', 'An'], ['off', 'Aus']], settings?.sound === false ? 'off' : 'on', async (v) => setMeta('settings', { ...(await getMeta('settings')), sound: v === 'on' }), 'Zugton')));
}
