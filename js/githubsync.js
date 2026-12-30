// Speichert den Stand in einem GitHub-Repo, damit alle Geräte ihn teilen (Aufbau: repofiles.js).
// Der Zugangsschlüssel bleibt in diesem Browser: Er landet nie in der Speicherdatei
// und geht nur an api.github.com.
import { check, merge } from './merge.js';
import { LEGACY, STATE, changes, idOf } from './repofiles.js';
import { applyData, exportAll, getMeta, setMeta, store } from './store.js';

export const DEFAULT_REPO = 'geriok/chess'; // bewusst öffentlich, daher ohne Rückfrage
const API = 'https://api.github.com';
export const github = new EventTarget();
Object.assign(github, { state: 'none', message: '', repo: '' }); // none | connected | error
let config = null, timer = null, chain = Promise.resolve();

function set(state, message = '') {
  Object.assign(github, { state, message, repo: config?.repo ?? '' });
  github.dispatchEvent(new Event('change'));
}

async function call(cfg, path, { method = 'GET', accept = 'application/vnd.github+json', body } = {}) {
  let res;
  try {
    res = await fetch(`${API}/repos/${cfg.repo}${path}`, {
      method, cache: 'no-store', body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${cfg.token}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' },
    });
  } catch { throw new Error('GitHub ist gerade nicht erreichbar. Bei der nächsten Änderung wird es erneut versucht.'); }
  if (res.status === 401) throw new Error('Der Schlüssel ist ungültig oder abgelaufen.');
  if (res.status === 403) throw new Error('Der Schlüssel darf das nicht. Er braucht „Contents: Read and write“ für dieses Repo.');
  return res;
}

async function json(cfg, path, options) {
  const res = await call(cfg, path, options);
  if (!res.ok) throw new Error(res.status === 404 ? 'Repo oder Branch nicht gefunden, oder der Schlüssel gilt nicht dafür.' : `GitHub antwortet mit Fehler ${res.status}.`);
  return res.json();
}

async function blob(cfg, sha) {
  const res = await call(cfg, `/git/blobs/${sha}`, { accept: 'application/vnd.github.raw+json' });
  if (!res.ok) throw new Error(`GitHub antwortet mit Fehler ${res.status}.`);
  return res.text();
}
function parse(text, path) {
  try { return JSON.parse(text); } catch { throw new Error(`${path} im Repo ist beschädigt. Es wurde nichts überschrieben.`); }
}

/**
 * Ein Abgleich: nur fehlende Partien laden, zusammenführen, nur Neues schreiben.
 * Alles landet in einem einzigen Commit. Liefert false, wenn ein anderes Gerät schneller war.
 */
async function round(cfg) {
  const branch = cfg.branch ?? 'main';
  const parent = (await json(cfg, `/git/ref/heads/${branch}`)).object.sha;
  const baseTree = (await json(cfg, `/git/commits/${parent}`)).tree.sha;
  const listing = await json(cfg, `/git/trees/${baseTree}?recursive=1`);
  if (listing.truncated) throw new Error('Das Repo ist zu gross zum Abgleichen.');
  const tree = new Map(listing.tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));

  const local = await exportAll();
  const have = new Map(local.games.map((g) => [g.id, g]));
  const gone = new Set(local.meta.deleted ?? []);
  const known = [], missing = [];
  for (const [path, sha] of tree) {
    const id = idOf(path);
    if (!id || gone.has(id)) continue;
    if (have.get(id)?.review) known.push(have.get(id)); else missing.push([path, sha]);
  }
  while (missing.length) {
    known.push(...await Promise.all(missing.splice(0, 8).map(async ([path, sha]) => {
      const g = parse(await blob(cfg, sha), path);
      if (g?.id !== idOf(path) || !Array.isArray(g.moves)) throw new Error(`${path} im Repo ist beschädigt. Es wurde nichts überschrieben.`);
      return g;
    })));
  }
  const stateText = tree.has(STATE) ? await blob(cfg, tree.get(STATE)) : null;
  const state = stateText === null ? {} : parse(stateText, STATE);
  let data = merge(local, { meta: state.meta ?? {}, games: known });
  if (tree.has(LEGACY)) data = merge(data, check(parse(await blob(cfg, tree.get(LEGACY)), LEGACY)));
  if (cfg !== config) return true;
  await applyData(data);

  const entries = changes(data, tree, stateText);
  if (!entries.length) return true;
  const added = entries.filter((e) => e.content && idOf(e.path)).length;
  const message = added ? `${added === 1 ? 'Neue Partie' : `${added} neue Partien`}, Rating ${Math.round(data.meta.profile?.elo ?? 0)}` : 'Stand aktualisiert';
  const next = await json(cfg, '/git/trees', { method: 'POST', body: { base_tree: baseTree, tree: entries } });
  const commit = await json(cfg, '/git/commits', { method: 'POST', body: { message, tree: next.sha, parents: [parent] } });
  const moved = await call(cfg, `/git/refs/heads/${branch}`, { method: 'PATCH', body: { sha: commit.sha, force: false } });
  if (moved.status === 409 || moved.status === 422) return false;
  if (!moved.ok) throw new Error(`GitHub antwortet mit Fehler ${moved.status}.`);
  return true;
}

function sync() {
  const cfg = config;
  chain = chain.then(async () => {
    if (!cfg || cfg !== config) return;
    try {
      let ok = false;
      for (let i = 0; i < 3 && !ok; i++) ok = await round(cfg);
      if (!ok) throw new Error('Ein anderes Gerät speichert gerade. Bei der nächsten Änderung wird es erneut versucht.');
      if (cfg === config) set('connected');
    } catch (err) { if (cfg === config) set('error', err.message); }
  });
  return chain;
}

let gameWaiting = false;
function flush() { clearTimeout(timer); timer = null; gameWaiting = false; return sync(); }
// Partien sofort, Kleinigkeiten wie gelöste Aufgaben gebündelt: sonst gäbe es für jede einen Commit.
store.listeners.add((kind) => {
  if (!config) return;
  gameWaiting ||= kind === 'game';
  clearTimeout(timer);
  timer = setTimeout(flush, gameWaiting ? 1500 : 30000);
});
document.addEventListener('visibilitychange', () => { if (document.hidden && timer && config) flush(); });
addEventListener('online', () => config && sync());

/** Prüft Repo und Schlüssel. Öffentliche Repos nur mit ausdrücklichem allowPublic. */
export async function connectGithub(repo, token, allowPublic = false) {
  const name = repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(name)) throw new Error('Das Repo bitte als name/repo angeben.');
  const cfg = { repo: name, token: token.trim() };
  const res = await call(cfg, '');
  if (!res.ok) throw new Error('Repo nicht gefunden, oder der Schlüssel gilt nicht dafür.');
  const info = await res.json();
  cfg.branch = info.default_branch;
  if (!info.private && !allowPublic && name !== DEFAULT_REPO) throw Object.assign(new Error('Dieses Repo ist öffentlich: Jeder könnte deine Partien und dein Rating sehen.'), { isPublic: true });
  config = cfg;
  await setMeta('github', cfg);
  await sync();
}
export async function disconnectGithub() {
  config = null;
  clearTimeout(timer);
  await setMeta('github', null);
  set('none');
}
/** Beim Start abgleichen, aber höchstens kurz darauf warten. */
export async function restoreGithub() {
  config = (await getMeta('github')) ?? null;
  if (!config) return;
  set('connected');
  await Promise.race([sync(), new Promise((r) => setTimeout(r, 4000))]);
}
