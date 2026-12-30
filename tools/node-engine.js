// Startet dieselbe Stockfish-WASM-Datei wie im Browser unter Node (Tests, Kalibrierung).
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Engine } from '../js/engine.js';

export function nodeEngine() {
  // Die Datei ist CommonJS; ausserhalb dieses "type: module"-Pakets läuft sie unverändert.
  const dir = mkdtempSync(join(tmpdir(), 'sf-'));
  for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
    copyFileSync(new URL(`../vendor/stockfish/${f}`, import.meta.url), join(dir, f));
  }
  const child = spawn(process.execPath, [join(dir, 'stockfish-19-lite-single.js')], { stdio: ['pipe', 'pipe', 'ignore'] });
  const port = { send: (s) => child.stdin.write(s + '\n'), onLine: null };
  createInterface({ input: child.stdout }).on('line', (l) => port.onLine?.(l));
  const engine = new Engine(port);
  engine.quit = () => child.kill();
  return engine;
}
