/**
 * Second opinion on generated puzzles: a fresh engine searches each of the player's moves three times deeper
 * than the generator did and keeps only puzzles whose answer still stands clearly alone.
 * Usage: npx vite-node scripts/verify-puzzles.ts -- <outfile> <shard.json>...
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { turnOf } from '../src/core/chess/board';
import { playUci } from '../src/core/chess/game';
import { Engine } from '../src/core/engine/engine';
import { fromFen } from '../src/core/engine/position';
import { expectedScore } from '../src/core/engine/score';
import { nodeTransport } from './node-engine';

interface Row {
  id: string;
  fen: string;
  solution: string[];
}
const [out, ...shards] = process.argv.filter((a) => a.endsWith('.json')) as [string, ...string[]];
const rows = shards.flatMap((f) => JSON.parse(readFileSync(f, 'utf8')) as Row[]);
const engine = new Engine(nodeTransport, undefined, 64);
const kept: Row[] = [];
for (const p of rows) {
  const c = new Chess(p.fen);
  const me = turnOf(p.fen);
  let problem = '';
  for (let i = 0; i < p.solution.length && !problem; i++) {
    const move = p.solution[i]!;
    if (i % 2 === 0) {
      const r = await engine.evaluate(fromFen(c.fen()), { nodes: 1_200_000, multipv: 2 });
      const [a, b] = r.lines.map((l) => expectedScore(l.score, me));
      if (r.lines[0]!.moves[0] !== move) problem = `prefers ${r.lines[0]!.moves[0]} to ${move}`;
      else if (b !== undefined && a! - b < 0.12) problem = `gap only ${(a! - b).toFixed(2)} at ${move}`;
    }
    playUci(c, move);
  }
  if (problem) console.log(`dropped ${p.id}: ${problem}`);
  else kept.push(p);
}
writeFileSync(out, JSON.stringify(kept));
console.log(`${out}: kept ${kept.length} of ${rows.length}`);
engine.dispose();
process.exit(0);
