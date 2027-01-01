// Hält fest, welche Hilfe du in einer Partie genommen hast. ply = Index deines Zugs, für den sie galt.
// Einträge: {ply, type: 'tip' | 'explain' | 'takeback', uci?, undone?}
export const HELP = { tip: 'Tipp', explain: 'Erklärung', takeback: 'Zurückgenommen' };

export function addHelp(list = [], entry) {
  return list.some((h) => !h.undone && h.ply === entry.ply && h.type === entry.type && h.uci === entry.uci) ? list : [...list, entry];
}

/** Nach dem Zurücknehmen bis Halbzug n gehören spätere Hilfen zu einer verworfenen Zugfolge. */
export const undoHelp = (list = [], n) => list.map((h) => (h.ply > n ? { ...h, undone: true } : h));

/** Anzahl je Art, verworfene Zugfolgen eingeschlossen. */
export function countHelp(list = []) {
  const out = {};
  for (const h of list) out[h.type] = (out[h.type] ?? 0) + 1;
  return out;
}
export const helpAt = (game, ply) => (game.help ?? []).filter((h) => !h.undone && h.ply === ply);
