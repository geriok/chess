import { createFile, disconnect, file, openFile, supported, unlock } from '../filesync.js';
import { github } from '../githubsync.js';
import { fill, h } from '../ui.js';

/** Zeile mit dem Zustand der Speicherdatei. reload zeigt die Ansicht mit den neuen Daten. */
export function fileLine(reload) {
  const el = h('div.file-line', { role: 'status' });
  const button = (text, fn, after = reload) => h('button.btn', { type: 'button', onclick: async () => {
    try { await fn(); } catch (err) { fill(el, h('p', `Das hat nicht geklappt: ${err.message}`)); return; }
    draw();
    if (file.state === 'connected') after?.();
  } }, text);
  const draw = () => {
    if (github.state === 'connected' && file.state === 'none') return fill(el, h('p.small.muted', 'Speichert automatisch auf GitHub in ', h('strong', github.repo), '.'));
    if (github.state === 'error' && file.state === 'none') return fill(el, h('p.small', `GitHub: ${github.message} `, h('a', { href: '#/fortschritt' }, 'Einstellungen')));
    if (!supported) return fill(el, h('p.small.muted', 'Dieser Browser kann nicht selbst in eine Datei speichern, das können Chrome und Edge am Computer. Unter „Fortschritt“ kannst du stattdessen GitHub verbinden.'));
    if (file.state === 'connected') return fill(el, h('p.small.muted', 'Speichert automatisch in ', h('strong', file.name), '.'));
    if (file.state === 'locked') return fill(el, h('p.small', 'Der Browser braucht wieder deine Erlaubnis für ', h('strong', file.name), '.'), h('div.actions', button('Datei verbinden', unlock), button('Trennen', disconnect)));
    fill(el,
      h('p.small.muted', file.state === 'error' ? file.message : 'Noch keine Datei: Dein Stand liegt nur in diesem Browser.'),
      h('div.actions', button('Neue Datei anlegen', createFile), button('Vorhandene öffnen', openFile)));
  };
  draw();
  const on = () => (el.isConnected ? draw() : [file, github].forEach((t) => t.removeEventListener('change', on)));
  file.addEventListener('change', on);
  github.addEventListener('change', on);
  return el;
}
