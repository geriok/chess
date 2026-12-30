export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/** Stellungsschlüssel ohne Zugzähler. */
export const posKey = (fen) => fen.split(' ').slice(0, 4).join(' ');

export const PIECE = {
  p: { name: 'Bauer', plural: 'Bauern', art: 'der', akk: 'den', dein: 'Dein', deinen: 'deinen', ihn: 'ihn', seinen: 'seinen', angegriffen: 'angegriffenen', akkName: 'Bauern' },
  n: { name: 'Springer', plural: 'Springer', art: 'der', akk: 'den', dein: 'Dein', deinen: 'deinen', ihn: 'ihn', seinen: 'seinen', angegriffen: 'angegriffenen', akkName: 'Springer' },
  b: { name: 'Läufer', plural: 'Läufer', art: 'der', akk: 'den', dein: 'Dein', deinen: 'deinen', ihn: 'ihn', seinen: 'seinen', angegriffen: 'angegriffenen', akkName: 'Läufer' },
  r: { name: 'Turm', plural: 'Türme', art: 'der', akk: 'den', dein: 'Dein', deinen: 'deinen', ihn: 'ihn', seinen: 'seinen', angegriffen: 'angegriffenen', akkName: 'Turm' },
  q: { name: 'Dame', plural: 'Damen', art: 'die', akk: 'die', dein: 'Deine', deinen: 'deine', ihn: 'sie', seinen: 'ihren', angegriffen: 'angegriffene', akkName: 'Dame' },
  k: { name: 'König', plural: 'Könige', art: 'der', akk: 'den', dein: 'Dein', deinen: 'deinen', ihn: 'ihn', seinen: 'seinen', angegriffen: 'angegriffenen', akkName: 'König' },
};

/** Ein Zug in Worten, z. B. „Springer g1 → h3“. */
export const moveWords = (m) => (/^O-O/.test(m.san) ? `Rochade ${m.san.startsWith('O-O-O') ? '(lang)' : '(kurz)'}` : `${PIECE[m.piece].name} ${m.from} → ${m.to}`);

export const other = (c) => (c === 'w' ? 'b' : 'w');
export const uciToMove = (uci) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
export const moveToUci = (m) => m.from + m.to + (m.promotion ?? '');
export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Bewertung aus Weiss-Sicht als Text, z. B. +1.3 oder M4. */
export function evalText(line, turn) {
  const s = turn === 'w' ? 1 : -1;
  if (line.mate !== undefined) {
    if (line.mate === 0) return '#';
    return `${line.mate * s < 0 ? '−' : ''}M${Math.abs(line.mate)}`;
  }
  const v = Math.round((line.cp * s) / 10) / 10;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
}
