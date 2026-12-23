import { describe, expect, it } from 'vitest';
import { Engine, type EvalCache } from '@/core/engine/engine';
import { enginePositionAt, fromFen } from '@/core/engine/position';
import { parseInfo } from '@/core/engine/uci';
import { START_FEN } from '@/core/chess/game';
import { FakeTransport, gameFrom, tick } from '../fixtures/helpers';

const BLACK = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const setup = (cache?: EvalCache) => {
  const t = new FakeTransport();
  return { t, e: new Engine(() => t, cache) };
};
const gos = (t: FakeTransport) => t.sent.filter((s) => s.startsWith('go'));

describe('UCI parsing', () => {
  it('normalises scores to White', () => {
    const l = 'info depth 9 seldepth 12 multipv 2 score cp 35 nodes 100 pv e7e5 g1f3';
    expect(parseInfo(l, 'b')).toMatchObject({
      multipv: 2,
      depth: 9,
      score: { kind: 'cp', cp: -35 },
      pv: ['e7e5', 'g1f3'],
    });
    expect(parseInfo(l, 'w')?.score).toEqual({ kind: 'cp', cp: 35 });
  });
  it('reads mate scores with the right winner', () => {
    expect(parseInfo('info depth 5 score mate -2 nodes 1 pv e7e5', 'b')?.score).toEqual({
      kind: 'mate',
      moves: 2,
      winner: 'w',
    });
    expect(parseInfo('info depth 5 score mate 3 nodes 1 pv e7e5', 'b')?.score).toEqual({
      kind: 'mate',
      moves: 3,
      winner: 'b',
    });
  });
  it('ignores chatter', () => expect(parseInfo('info string hello', 'w')).toBeNull());
});

describe('engine queue', () => {
  it('handshakes, then returns MultiPV lines', async () => {
    const { t, e } = setup();
    const p = e.evaluate(fromFen(BLACK), { nodes: 10, multipv: 2 });
    await tick();
    expect(t.sent.slice(0, 3)).toEqual(['uci', 'ucinewgame', 'isready']);
    t.emit(
      'info depth 3 multipv 1 score cp 10 nodes 5 pv e7e5',
      'info depth 3 multipv 2 score cp -20 nodes 5 pv c7c5',
      'bestmove e7e5',
    );
    const r = await p;
    expect(r.lines.map((l) => l.score)).toEqual([
      { kind: 'cp', cp: -10 },
      { kind: 'cp', cp: 20 },
    ]);
    expect(r.engine).toBe('Fakefish');
  });
  it('never lets a cancelled search leak into the next one', async () => {
    const { t, e } = setup();
    const ac = new AbortController();
    const first = e.evaluate(fromFen(START_FEN), { nodes: 10, multipv: 1, signal: ac.signal });
    await tick();
    const second = e.evaluate(fromFen(BLACK), { nodes: 10, multipv: 1 });
    await tick();
    ac.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(t.sent.at(-1)).toBe('stop');
    expect(gos(t)).toHaveLength(1); // the next search waits for the old bestmove
    t.emit('info depth 9 multipv 1 score cp 999 nodes 5 pv e2e4', 'bestmove e2e4');
    await tick();
    expect(gos(t)).toHaveLength(2);
    t.emit('info depth 3 multipv 1 score cp 10 nodes 5 pv e7e5', 'bestmove e7e5');
    expect((await second).lines[0]).toEqual({ score: { kind: 'cp', cp: -10 }, moves: ['e7e5'] });
  });
  it('runs urgent work before background work', async () => {
    const { t, e } = setup();
    void e.evaluate(fromFen(START_FEN), { nodes: 1, multipv: 1, priority: 5 });
    await tick();
    void e.evaluate(fromFen(START_FEN), { nodes: 2, multipv: 1, priority: 5 });
    void e.evaluate(fromFen(START_FEN), { nodes: 3, multipv: 1, priority: 0 });
    await tick();
    t.emit('bestmove e2e4');
    await tick();
    expect(gos(t).at(-1)).toBe('go nodes 3');
  });
  it('finishes an unlimited search when stopped', async () => {
    const { t, e } = setup();
    const ac = new AbortController();
    const p = e.evaluate(fromFen(START_FEN), { infinite: true, multipv: 1, signal: ac.signal });
    await tick();
    t.emit('info depth 30 multipv 1 score cp 25 nodes 5 pv e2e4');
    ac.abort();
    t.emit('bestmove e2e4');
    expect((await p).depth).toBe(30);
  });
  it('recovers after a crash with a fresh worker', async () => {
    const made: FakeTransport[] = [];
    const e = new Engine(() => (made.push(new FakeTransport()), made.at(-1)!));
    const p = e.evaluate(fromFen(START_FEN), { nodes: 1, multipv: 1 });
    await tick();
    made[0]!.fail('out of memory');
    await expect(p).rejects.toThrow(/out of memory/);
    expect(made[0]!.terminated).toBe(true);
    const q = e.evaluate(fromFen(START_FEN), { nodes: 1, multipv: 1 });
    await tick();
    made[1]!.emit('info depth 1 score cp 1 nodes 1 pv e2e4', 'bestmove e2e4');
    expect((await q).lines).toHaveLength(1);
  });
  it('answers finished positions without the engine', async () => {
    const { t, e } = setup();
    const mate = await e.evaluate(fromFen('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'), {
      nodes: 1,
      multipv: 1,
    });
    expect(mate.lines[0]!.score).toEqual({ kind: 'mate', moves: 0, winner: 'b' });
    expect(t.sent).toEqual([]);
  });
  it('only reuses cached results from the same budget', async () => {
    const store = new Map<string, never>();
    const cache: EvalCache = {
      get: async (k) => store.get(k),
      put: async (k, v) => void store.set(k, v as never),
    };
    const { t, e } = setup(cache);
    const run = (nodes: number) => e.evaluate(fromFen(START_FEN), { nodes, multipv: 1 });
    const a = run(10);
    await tick();
    t.emit('info depth 1 score cp 1 nodes 1 pv e2e4', 'bestmove e2e4');
    await a;
    await run(10);
    expect(gos(t)).toHaveLength(1);
    void run(20);
    await tick();
    expect(gos(t)).toHaveLength(2);
  });
});

it('keeps repetition history since the last irreversible move', () => {
  const g = gameFrom('e4 e5 Nf3 Nc6 Ng1 Nb8');
  const p = enginePositionAt(g, 6);
  expect(p.moves).toEqual(['g1f3', 'b8c6', 'f3g1', 'c6b8']);
  expect(p.fen).toBe(g.moves[1]!.fenAfter);
});
