/** Usage: npm run data:openings -- <path to a lichess-org/chess-openings checkout> */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import { epd } from '../src/core/chess/epd';

const dir = process.argv.at(-1)!;
const rows: string[][] = [];
for (const f of ['a', 'b', 'c', 'd', 'e']) {
  for (const line of readFileSync(join(dir, `${f}.tsv`), 'utf8')
    .split('\n')
    .slice(1)) {
    const [eco, name, pgn] = line.split('\t');
    if (!eco || !name || !pgn) continue;
    const c = new Chess();
    c.loadPgn(pgn);
    rows.push([eco, name, c.history().join(' '), epd(c.fen())]);
  }
}
writeFileSync('src/data/openings.json', '[\n' + rows.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n');
console.log(rows.length, 'opening lines');
