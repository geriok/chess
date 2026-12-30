// Speichert automatisch in eine Datei deiner Wahl (Chrome und Edge am Computer).
// Vor jedem Schreiben wird die Datei gelesen und zusammengeführt. So bleibt auch erhalten,
// was ein anderes Gerät über einen Cloud-Ordner hineingeschrieben hat.
import { check, merge } from './merge.js';
import { applyData, exportAll, getMeta, setMeta, store } from './store.js';

export const supported = 'showSaveFilePicker' in window;
export const file = new EventTarget();
file.state = 'none'; // none | connected | locked | error
file.message = '';
let handle = null, timer = null, chain = Promise.resolve();
const TYPES = [{ description: 'Schachdaten', accept: { 'application/json': ['.json'] } }];

function set(state, message = '') {
  file.state = state;
  file.message = message;
  file.name = handle?.name ?? '';
  file.dispatchEvent(new Event('change'));
}

function sync() {
  const target = handle;
  chain = chain.then(async () => {
    if (!target || target !== handle) return;
    try {
      const text = await (await target.getFile()).text();
      const local = await exportAll();
      let data = local;
      if (text.trim()) {
        let remote;
        try { remote = check(JSON.parse(text)); } catch { throw new Error('Die Datei enthält etwas anderes und wurde nicht überschrieben.'); }
        data = merge(local, remote);
        await applyData(data);
      }
      const json = JSON.stringify(data);
      if (json !== text) {
        const out = await target.createWritable();
        await out.write(json);
        await out.close();
      }
      if (target === handle) set('connected');
    } catch (err) {
      if (target !== handle) return;
      if (err.name === 'NotAllowedError') set('locked');
      else set('error', err.name === 'NotFoundError' ? 'Die Datei wurde nicht gefunden. Vielleicht wurde sie verschoben.' : err.message);
    }
  });
  return chain;
}

store.listeners.add(() => {
  if (!handle || file.state === 'locked') return;
  clearTimeout(timer);
  timer = setTimeout(sync, 400);
});

async function connect(pick) {
  let picked;
  try { picked = await pick(); } catch (err) { if (err.name === 'AbortError') return; throw err; }
  if (await picked.requestPermission({ mode: 'readwrite' }) !== 'granted') return;
  handle = picked;
  await setMeta('file', handle);
  await sync();
}
export const createFile = () => connect(() => showSaveFilePicker({ suggestedName: 'schach.json', types: TYPES }));
export const openFile = () => connect(async () => (await showOpenFilePicker({ types: TYPES }))[0]);

/** Browser fragen nach einem Neustart evtl. erneut um Erlaubnis; das geht nur nach einem Klick. */
export async function unlock() {
  if (handle && await handle.requestPermission({ mode: 'readwrite' }) === 'granted') await sync();
}
export async function disconnect() {
  handle = null;
  clearTimeout(timer);
  await setMeta('file', null);
  set('none');
}
export async function restore() {
  if (!supported) return;
  handle = (await getMeta('file')) ?? null;
  if (!handle) return;
  if (await handle.queryPermission({ mode: 'readwrite' }) === 'granted') await sync();
  else set('locked');
}
