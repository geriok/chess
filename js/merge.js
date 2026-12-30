// Führt zwei Datenstände zusammen (Browser und Datei), ohne dass Partien verloren gehen.
export const FORMAT = 'chess-backup';

export function check(data) {
  if (data?.format !== FORMAT || !Array.isArray(data.games)) throw new Error('Das ist keine Speicherdatei dieser App.');
  return data;
}

/** a hat Vorrang bei Gleichstand. */
export function merge(a, b) {
  const deleted = [...new Set([...(a.meta?.deleted ?? []), ...(b.meta?.deleted ?? [])])];
  const games = new Map();
  for (const g of [...a.games, ...b.games]) {
    const have = games.get(g.id);
    if (!deleted.includes(g.id) && (!have || (!have.review && g.review))) games.set(g.id, g);
  }
  const training = { ...(a.meta?.training ?? {}) };
  for (const [id, s] of Object.entries(b.meta?.training ?? {})) {
    if (!training[id] || (s.at ?? 0) > (training[id].at ?? 0)) training[id] = s;
  }
  const pa = a.meta?.profile, pb = b.meta?.profile;
  // Das jüngere Profil gilt. Ein frisch angelegtes ohne Partien verdrängt aber nie ein gespieltes.
  const played = (side) => side.games.some((g) => g.review);
  const newer = (pb?.updated ?? 0) > (pa?.updated ?? 0);
  const profile = !pa || (pb && (played(a) === played(b) ? newer : played(b))) ? pb : pa;
  return {
    format: FORMAT, version: 2,
    meta: { profile, training, deleted, settings: a.meta?.settings ?? b.meta?.settings },
    games: [...games.values()].sort((x, y) => x.date - y.date),
  };
}
