// Aufbau der Daten im Repo:
//   daten/README.md      Übersicht aller Partien, auf GitHub direkt lesbar
//   daten/stand.json     Rating, Training, Einstellungen
//   daten/partien/…      eine Datei je Partie, z. B. 2026-12-30_10-51_weiss_sieg_g1798624303212.json
import { FORMAT } from './merge.js';

export const DIR = 'daten/partien/';
export const STATE = 'daten/stand.json';
export const OVERVIEW = 'daten/README.md';
export const LEGACY = 'schach.json'; // früher lag alles in einer Datei

const two = (n) => String(n).padStart(2, '0');
const RESULT = (g) => (g.score === 1 ? 'Sieg' : g.score === 0 ? 'Niederlage' : 'Remis');
const day = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

export function fileName(g) {
  const d = new Date(g.date);
  return `${DIR}${day(d)}_${two(d.getHours())}-${two(d.getMinutes())}_${g.color === 'w' ? 'weiss' : 'schwarz'}_${RESULT(g).toLowerCase()}_${g.id}.json`;
}
/** Partie-Kennung aus dem Dateinamen. Über sie wird verglichen, nie über die Uhrzeit (Zeitzonen). */
export const idOf = (path) => (path.startsWith(DIR) ? path.match(/_([^_/]+)\.json$/)?.[1] ?? null : null);

export const stateFile = (data) => `${JSON.stringify({ format: FORMAT, version: 3, meta: data.meta }, null, 1)}\n`;

export function overviewFile(games, names) {
  const rows = [...games].sort((a, b) => b.date - a.date).map((g) => {
    const d = new Date(g.date), own = g.review?.[g.color];
    const bot = g.bots?.length ? Math.round(g.bots.reduce((a, b) => a + b, 0) / g.bots.length) : '–';
    const when = `${day(d)} ${two(d.getHours())}:${two(d.getMinutes())}`;
    const path = names.get(g.id);
    return `| ${path ? `[${when}](${path.replace('daten/', '')})` : when} | ${g.color === 'w' ? 'Weiss' : 'Schwarz'} | ${bot} | ${RESULT(g)}, ${g.reason} | ${own?.accuracy == null ? '–' : `${Math.round(own.accuracy)} %`} | ${g.rating ? Math.round(g.rating.after) : '–'} |`;
  });
  return `# Partien\n\nWird von der App nach jeder Partie aktualisiert.\n\n| Wann | Farbe | Bot | Ergebnis | Genauigkeit | Rating danach |\n|---|---|---|---|---|---|\n${rows.join('\n')}\n`;
}

/**
 * Was muss im Repo geändert werden, damit es data entspricht?
 * @param tree Map Pfad → sha des aktuellen Repo-Stands
 * @param remoteState Text von stand.json im Repo
 * @returns Einträge für die Git-Trees-API ({path, content} oder {path, sha: null} zum Löschen)
 */
export function changes(data, tree, remoteState) {
  const names = new Map();
  const out = [];
  const keep = new Set(data.games.map((g) => g.id));
  for (const path of tree.keys()) {
    const id = idOf(path);
    if (!id) continue;
    if (keep.has(id) && !names.has(id)) names.set(id, path);
    else if (!keep.has(id) && !data.meta.deleted?.includes(id)) continue; // unbekannt: nie anfassen
    else out.push({ path, sha: null });
  }
  for (const g of data.games) {
    // Erst nach der Analyse: Danach ändert sich eine Partie nie mehr, eine Datei wird genau einmal geschrieben.
    if (names.has(g.id) || !g.review) continue;
    names.set(g.id, fileName(g));
    out.push({ path: names.get(g.id), content: JSON.stringify(g) });
  }
  if (tree.has(LEGACY)) out.push({ path: LEGACY, sha: null });
  if (out.length || !tree.has(OVERVIEW)) out.push({ path: OVERVIEW, content: overviewFile(data.games.filter((g) => names.has(g.id)), names) });
  const state = stateFile(data);
  if (state !== remoteState) out.push({ path: STATE, content: state });
  return out.map((e) => ({ mode: '100644', type: 'blob', ...e }));
}
