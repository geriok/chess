import { fill, h } from './ui.js';
import { resumePending } from './services.js';
import { restore } from './filesync.js';
import { restoreGithub } from './githubsync.js';
import { playView } from './views/play.js';
import { reviewView } from './views/review.js';
import { gamesView } from './views/games.js';
import { trainView } from './views/train.js';
import { progressView } from './views/progress.js';

const ROUTES = { '': playView, partie: reviewView, partien: gamesView, training: trainView, fortschritt: progressView };
const NAV = [['', 'Spielen'], ['partien', 'Partien'], ['training', 'Training'], ['fortschritt', 'Fortschritt']];
const root = document.getElementById('app');
const nav = document.getElementById('nav');
let cleanup = null, token = 0;

async function route() {
  const mine = ++token;
  const [name = '', ...args] = location.hash.replace(/^#\/?/, '').split('/');
  fill(nav, NAV.map(([key, label]) => h('a', { href: `#/${key}`, 'aria-current': (key === name || (key === 'partien' && name === 'partie')) && 'page' }, label)));
  cleanup?.();
  cleanup = null;
  // Eigener Container je Aufruf: Eine langsam ladende alte Ansicht kann die neue nicht überschreiben.
  const view = h('div.view');
  root.replaceChildren(view);
  scrollTo(0, 0);
  try {
    const done = await (ROUTES[name] ?? playView)(view, args);
    if (mine === token) cleanup = done ?? null; else done?.();
  } catch (err) {
    console.error(err);
    fill(view, h('section.narrow', h('h1', 'Etwas ist schiefgelaufen'), h('p.muted', String(err.message ?? err)), h('a.btn', { href: '#/' }, 'Zur Startseite')));
  }
}
addEventListener('hashchange', route);
// Erst die Datei einlesen, dann anzeigen. Eine unlesbare Datei darf den Start nicht verhindern.
await Promise.all([restore(), restoreGithub()].map((p) => p.catch(console.error)));
await route();
navigator.storage?.persist?.();
resumePending();
