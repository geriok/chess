// Arbeitsspeicher im Browser (IndexedDB). Dauerhaft liegt alles in deiner Datei, siehe filesync.js und githubsync.js.
import { check, merge } from './merge.js';

let dbPromise;
function db() {
  return dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('chess', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('games', { keyPath: 'id' });
      req.result.createObjectStore('meta');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx(store, mode, fn) {
  const t = (await db()).transaction(store, mode);
  const req = fn(t.objectStore(store));
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve(req?.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

/** Wird nach jeder Änderung an speicherwürdigen Daten gerufen (filesync.js, githubsync.js). */
export const store = { listeners: new Set() };
const changed = (kind) => { for (const fn of store.listeners) fn(kind); };
const SYNCED = ['profile', 'settings', 'training', 'deleted'];

export const getGame = (id) => tx('games', 'readonly', (s) => s.get(id));
export const allGames = async () => (await tx('games', 'readonly', (s) => s.getAll())).sort((a, b) => a.date - b.date);
export const getMeta = (key) => tx('meta', 'readonly', (s) => s.get(key));
export async function putGame(game) {
  await tx('games', 'readwrite', (s) => s.put(game));
  if (game.review) changed('game');
  else changed('pending');
}
export async function setMeta(key, value) {
  await tx('meta', 'readwrite', (s) => s.put(value, key));
  if (SYNCED.includes(key)) changed();
}
export async function deleteGame(id) {
  await tx('games', 'readwrite', (s) => s.delete(id));
  // Merken, damit die Partie nicht aus der Datei zurückkommt
  await setMeta('deleted', [...((await getMeta('deleted')) ?? []), id]);
}

export async function exportAll() {
  const meta = {};
  for (const k of SYNCED) meta[k] = await getMeta(k);
  return merge({ meta, games: await allGames() }, { games: [] });
}

/** Übernimmt zusammengeführte Daten, ohne erneut ein Speichern auszulösen. */
export async function applyData(incoming) {
  // Noch einmal mit dem aktuellen Stand mischen: Seit dem Lesen kann etwas dazugekommen sein.
  const data = merge(await exportAll(), incoming);
  const have = new Map((await allGames()).map((g) => [g.id, g]));
  for (const g of data.games) if (!have.get(g.id)?.review) await tx('games', 'readwrite', (s) => s.put(g));
  for (const id of data.meta.deleted ?? []) if (have.has(id)) await tx('games', 'readwrite', (s) => s.delete(id));
  for (const k of SYNCED) if (data.meta[k] !== undefined) await tx('meta', 'readwrite', (s) => s.put(data.meta[k], k));
}
export async function importData(data) {
  await applyData(check(data));
  changed('game');
}
export async function clearAll() {
  await tx('games', 'readwrite', (s) => s.clear());
  await tx('meta', 'readwrite', (s) => s.clear());
}
