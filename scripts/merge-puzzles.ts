/** Combines generated shards into src/data/puzzles.json. Usage: npx vite-node scripts/merge-puzzles.ts -- <shard.json>... */
import { readFileSync, writeFileSync } from 'node:fs';
import { epd } from '../src/core/chess/epd';

interface Row {
  id: string;
  fen: string;
  solution: string[];
  accepted: string[];
  themes: string[];
  skill: string;
  rating: number;
}
const files = process.argv.filter((a) => a.endsWith('.json'));
const seen = new Set<string>();
const rows = files
  .flatMap((f) => JSON.parse(readFileSync(f, 'utf8')) as Row[])
  .filter((r) => !seen.has(epd(r.fen)) && seen.add(epd(r.fen)))
  .sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id));
writeFileSync('src/data/puzzles.json', `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
const by = (k: (r: Row) => string) => {
  const n = new Map<string, number>();
  rows.forEach((r) => n.set(k(r), (n.get(k(r)) ?? 0) + 1));
  return [...n].map(([a, b]) => `${a} ${b}`).join(', ');
};
console.log(
  `${rows.length} puzzles. Skills: ${by((r) => r.skill)}. Lengths: ${by((r) => String(r.solution.length))}`,
);
