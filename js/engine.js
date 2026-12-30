// Dünner UCI-Wrapper um Stockfish. Aufträge laufen nacheinander, jeder ist per
// AbortSignal abbrechbar. Alle Bewertungen sind aus Sicht der Seite am Zug.

export class Aborted extends Error {}

/** Gewinnchance in Prozent (0–100) aus einer Engine-Bewertung. */
export function winPct({ cp, mate }) {
  if (mate !== undefined && mate !== null) return mate > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export class Engine {
  /** @param port {send(string), onLine: callback} */
  constructor(port) {
    this.port = port;
    this.listener = null;
    this.tail = Promise.resolve();
    this.options = {};
    port.onLine = (line) => this.listener?.(line);
    this.ready = this.#enqueue(async () => {
      await this.#command('uci', 'uciok');
      port.send('setoption name Hash value 32');
      await this.#command('isready', 'readyok');
    });
  }

  static browser() {
    const url = new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url);
    const worker = new Worker(url);
    const port = { send: (s) => worker.postMessage(s), onLine: null };
    worker.onmessage = (e) => port.onLine?.(String(e.data));
    const engine = new Engine(port);
    worker.onerror = (e) => engine.onError?.(e);
    return engine;
  }

  #enqueue(job) {
    const run = this.tail.then(job);
    this.tail = run.catch(() => {});
    return run;
  }

  #command(cmd, until) {
    return new Promise((resolve) => {
      this.listener = (line) => { if (line.startsWith(until)) resolve(); };
      this.port.send(cmd);
    });
  }

  #set(name, value) {
    if (this.options[name] === value) return;
    this.options[name] = value;
    this.port.send(`setoption name ${name} value ${value}`);
  }

  newGame() {
    return this.#enqueue(async () => {
      this.port.send('ucinewgame');
      await this.#command('isready', 'readyok');
    });
  }

  /**
   * Analysiert eine Stellung. Mit partial liefert ein Abbruch das bisherige Ergebnis.
   * @returns {Promise<{best: string, depth: number, lines: Array<{move, pv, cp?, mate?, win}>}>}
   */
  analyse(fen, { depth, movetime, multipv = 1, elo = null, signal, partial = false, onUpdate } = {}) {
    return this.#enqueue(() => new Promise((resolve, reject) => {
      if (signal?.aborted && !partial) return reject(new Aborted());
      this.#set('MultiPV', multipv);
      this.#set('UCI_LimitStrength', elo !== null);
      if (elo !== null) this.#set('UCI_Elo', Math.round(Math.min(3190, Math.max(1320, elo))));

      const byDepth = new Map();
      let complete = null;
      const stop = () => this.port.send('stop');
      signal?.addEventListener('abort', stop, { once: true });

      this.listener = (line) => {
        if (line.startsWith('info ')) {
          const info = parseInfo(line);
          if (!info) return;
          if (!byDepth.has(info.depth)) byDepth.set(info.depth, []);
          const lines = byDepth.get(info.depth);
          lines[info.multipv - 1] = info.line;
          const expected = complete ? complete.lines.length : multipv;
          if (lines.length >= expected && !lines.includes(undefined)) {
            complete = { depth: info.depth, lines: [...lines] };
            onUpdate?.(complete);
          }
        } else if (line.startsWith('bestmove')) {
          signal?.removeEventListener('abort', stop);
          this.listener = null;
          if (signal?.aborted && !partial) return reject(new Aborted());
          if (!complete) {
            const depths = [...byDepth.keys()].sort((a, b) => b - a);
            // Letzte Tiefe kann bei Zeitlimit unvollständig sein – die mit den meisten Linien zählt.
            const d = depths.reduce((best, x) =>
              best === undefined || count(byDepth.get(x)) > count(byDepth.get(best)) ? x : best, undefined);
            complete = { depth: d ?? 0, lines: d === undefined ? [] : byDepth.get(d).filter(Boolean) };
          }
          const best = line.split(' ')[1];
          resolve({ ...complete, best });
        }
      };
      this.port.send(`position fen ${fen}`);
      this.port.send(`go${depth ? ` depth ${depth}` : ''}${movetime ? ` movetime ${movetime}` : ''}`);
      if (signal?.aborted) stop();
    }));
  }
}

const count = (lines) => lines.filter(Boolean).length;

export function parseInfo(line) {
  if (/ (lower|upper)bound /.test(line)) return null;
  const m = line.match(/ depth (\d+) .*?(?:multipv (\d+) )?score (cp|mate) (-?\d+) .*? pv (.+)$/);
  if (!m) return null;
  const pv = m[5].trim().split(/\s+/);
  const score = { [m[3]]: Number(m[4]) };
  return {
    depth: Number(m[1]),
    multipv: Number(m[2] ?? 1),
    line: { move: pv[0], pv, ...score, win: winPct(score) },
  };
}
