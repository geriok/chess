// Speichert den Stand als Datei in einem GitHub-Repo, damit alle Geräte ihn teilen.
// Der Zugangsschlüssel bleibt in diesem Browser: Er landet nie in der Speicherdatei
// und geht nur an api.github.com.
import { check, merge } from './merge.js';
import { applyData, exportAll, getMeta, setMeta, store } from './store.js';

const PATH = 'schach.json';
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

function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Ein Abgleich: lesen, zusammenführen, schreiben. Liefert false, wenn jemand dazwischenkam. */
async function round(cfg) {
  const info = await call(cfg, `/contents/${PATH}`, { accept: 'application/vnd.github.object+json' });
  let sha, text = '';
  if (info.ok) {
    sha = (await info.json()).sha;
    // Als Blob über die sha gelesen: gehört sicher zusammen und klappt auch über 1 MB
    const raw = await call(cfg, `/git/blobs/${sha}`, { accept: 'application/vnd.github.raw+json' });
    if (!raw.ok) throw new Error(`GitHub antwortet mit Fehler ${raw.status}.`);
    text = await raw.text();
  } else if (info.status !== 404) throw new Error(`GitHub antwortet mit Fehler ${info.status}.`);

  let data = await exportAll();
  if (text.trim()) {
    let remote;
    try { remote = check(JSON.parse(text)); } catch { throw new Error(`${PATH} im Repo enthält etwas anderes und wurde nicht überschrieben.`); }
    data = merge(data, remote);
    if (cfg !== config) return true;
    await applyData(data);
  }
  const json = JSON.stringify(data);
  if (json === text) return true;
  const put = await call(cfg, `/contents/${PATH}`, { method: 'PUT', body: { message: `Stand: ${data.games.length} Partien`, content: toBase64(json), sha } });
  if (put.status === 409 || put.status === 422) return false;
  if (!put.ok) throw new Error(put.status === 404 ? 'Der Schlüssel darf in dieses Repo nicht schreiben.' : `GitHub antwortet mit Fehler ${put.status}.`);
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

store.listeners.add(() => {
  if (!config) return;
  clearTimeout(timer);
  timer = setTimeout(sync, 3000); // mehrere Änderungen in einen Commit bündeln
});
addEventListener('online', () => config && sync());

/** Prüft Repo und Schlüssel. Öffentliche Repos nur mit ausdrücklichem allowPublic. */
export async function connectGithub(repo, token, allowPublic = false) {
  const name = repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(name)) throw new Error('Das Repo bitte als name/repo angeben.');
  const cfg = { repo: name, token: token.trim() };
  const res = await call(cfg, '');
  if (!res.ok) throw new Error('Repo nicht gefunden, oder der Schlüssel gilt nicht dafür.');
  if (!(await res.json()).private && !allowPublic && name !== DEFAULT_REPO) throw Object.assign(new Error('Dieses Repo ist öffentlich: Jeder könnte deine Partien und dein Rating sehen.'), { isPublic: true });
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
