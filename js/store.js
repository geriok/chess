// Alle Daten bleiben im Browser (IndexedDB).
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

export const getGame = (id) => tx('games', 'readonly', (s) => s.get(id));
export const putGame = (game) => tx('games', 'readwrite', (s) => s.put(game));
export const deleteGame = (id) => tx('games', 'readwrite', (s) => s.delete(id));
export const allGames = async () => (await tx('games', 'readonly', (s) => s.getAll())).sort((a, b) => a.date - b.date);
export const getMeta = (key) => tx('meta', 'readonly', (s) => s.get(key));
export const setMeta = (key, value) => tx('meta', 'readwrite', (s) => s.put(value, key));

const META = ['profile', 'settings', 'training', 'current'];
export async function exportAll() {
  const meta = {};
  for (const k of META) meta[k] = await getMeta(k);
  return { format: 'chess-backup', version: 1, meta, games: await allGames() };
}
export async function importAll(data) {
  if (data?.format !== 'chess-backup' || !Array.isArray(data.games)) throw new Error('Das ist keine Sicherung dieser App.');
  await clearAll();
  for (const g of data.games) await putGame(g);
  for (const k of META) if (data.meta?.[k] !== undefined) await setMeta(k, data.meta[k]);
}
export async function clearAll() {
  await tx('games', 'readwrite', (s) => s.clear());
  await tx('meta', 'readwrite', (s) => s.clear());
}
