/**
 * Strength ladder. Usage: npm run calibrate -- <lowElo> <highElo> <games>
 *   or: npm run calibrate -- anchor <elo> <stockfishElo> <games>
 * The anchor plays Stockfish limited with UCI_Elo at 60 ms a move.
 */
import { Chess } from 'chess.js';
import { gameEnd } from '../src/core/chess/game';
import { loadOpenings } from '../src/core/chess/openings';
import { Engine } from '../src/core/engine/engine';
import { fromFen } from '../src/core/engine/position';
import { ARCHETYPE_IDS } from '../src/core/opponents/archetypes';
import { chooseMove } from '../src/core/opponents/choose';
import { createRng } from '../src/utils/rng';
import { nodeTransport } from './node-engine';
import { playGame } from './selfplay';

const args = process.argv.slice(process.argv.indexOf('--') + 1).filter((a) => !a.includes('/'));
const book = await loadOpenings();
const engine = new Engine(nodeTransport);
const rng = createRng(2024);
const mk = (elo: number) => ({
  name: '',
  avatarSeed: 0,
  band: '',
  elo,
  archetype: rng.pick(ARCHETYPE_IDS),
  seed: rng.int(1, 1e9),
});
const implied = (s: number) => (s <= 0 ? -800 : s >= 1 ? 800 : Math.round(-400 * Math.log10(1 / s - 1)));

if (args[0] === 'anchor') {
  const [elo, sf, n] = args.slice(1).map(Number) as [number, number, number];
  const limited = new Engine(() => {
    const t = nodeTransport();
    return {
      ...t,
      send: (c) => {
        if (c === 'ucinewgame') {
          t.send('setoption name UCI_LimitStrength value true');
          t.send(`setoption name UCI_Elo value ${sf}`);
        }
        t.send(c);
      },
    };
  });
  let score = 0;
  for (let i = 0; i < n; i++) {
    const c = new Chess();
    const me = mk(elo);
    const color = i % 2 ? 'b' : 'w';
    while (!gameEnd(c) && c.history().length < 200) {
      let uci: string;
      if (c.turn() === color)
        uci = (
          await chooseMove({
            chess: c,
            position: fromFen(c.fen()),
            history: c.history(),
            opponent: me,
            engine,
            book,
          })
        ).uci;
      else {
        // bestmove carries the weakened choice, the PV does not: read it off the wire.
        uci = await limitedMove(limited, c.fen());
      }
      c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    }
    const r = gameEnd(c)?.result;
    score += !r || r === '1/2-1/2' ? 0.5 : (r === '1-0') === (color === 'w') ? 1 : 0;
  }
  console.log(`anchor model=${elo} vs SF${sf}: ${score}/${n} → implied ${sf + implied(score / n)}`);
  limited.dispose();
} else {
  const [a, b, n] = args.map(Number) as [number, number, number];
  let score = 0;
  let plies = 0;
  const via: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const [lo, hi] = [mk(a), mk(b)];
    const g = i % 2 ? await playGame(lo, hi, engine, book) : await playGame(hi, lo, engine, book);
    plies += g.chess.history().length;
    Object.entries(g.via).forEach(([k, v]) => (via[k] = (via[k] ?? 0) + v));
    const r = g.end?.result;
    score += !r || r === '1/2-1/2' ? 0.5 : (r === '1-0') === (i % 2 === 0) ? 1 : 0;
  }
  console.log(
    `ladder ${b} vs ${a}: ${score}/${n} → gap ${implied(score / n)} (target ${b - a}), avg plies ${Math.round(plies / n)}, via ${JSON.stringify(via)}`,
  );
}
engine.dispose();
process.exit(0);

async function limitedMove(e: Engine, fen: string): Promise<string> {
  const t = (e as unknown as { transport: { onLine?: unknown } | null }).transport;
  if (!t) await e.init();
  const tr = (e as unknown as { transport: { send(c: string): void; onLine(cb: (l: string) => void): void } })
    .transport;
  return new Promise((res) => {
    let done = false;
    tr.onLine((l) => {
      if (!done && l.startsWith('bestmove')) {
        done = true;
        res(l.split(' ')[1]!);
      }
    });
    tr.send(`position fen ${fen}`);
    tr.send('go movetime 60');
  });
}
