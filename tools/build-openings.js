// Erzeugt data/openings.json aus den TSV-Dateien von lichess-org/chess-openings (CC0).
// Aufruf: node tools/build-openings.js <Ordner mit a.tsv … e.tsv>
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from '../vendor/chessjs/chess.js';
import { posKey } from '../js/util.js';

const named = {}, book = new Set();
for (const f of 'abcde') {
  for (const row of readFileSync(`${process.argv[2]}/${f}.tsv`, 'utf8').trim().split('\n').slice(1)) {
    const [eco, name, pgn] = row.split('\t');
    const chess = new Chess();
    for (const san of pgn.replace(/\d+\.+/g, '').trim().split(/\s+/)) {
      chess.move(san);
      book.add(posKey(chess.fen()));
    }
    named[posKey(chess.fen())] = `${eco} ${name}`;
  }
}
for (const k of book) named[k] ??= 0;
writeFileSync(new URL('../data/openings.json', import.meta.url), JSON.stringify(named));
console.log(Object.keys(named).length, 'Stellungen');
