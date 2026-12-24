import { describe, expect, it } from 'vitest';
import type { Engine } from '@/core/engine/engine';
import { fromFen } from '@/core/engine/position';
import { EnginePool } from '@/core/engine/pool';

/** Stand-in engines that finish only when told to. */
function setup(width: number) {
  const made: { jobs: (() => void)[]; disposed: boolean }[] = [];
  const pool = new EnginePool(
    () => {
      const e = { jobs: [] as (() => void)[], disposed: false };
      made.push(e);
      return {
        setHash: () => {},
        dispose: () => (e.disposed = true),
        evaluate: () => new Promise((resolve) => e.jobs.push(() => resolve({}))),
      } as unknown as Engine;
    },
    () => width,
  );
  const ask = () => pool.evaluate(fromFen('8/8/8/8/8/8/8/K1k5 w - - 0 1'), { nodes: 1, multipv: 1 });
  return { made, pool, ask };
}

describe('engine pool', () => {
  it('starts engines only as needed and shares the work', () => {
    const { made, ask } = setup(2);
    void ask();
    expect(made).toHaveLength(1);
    void ask();
    void ask();
    void ask();
    expect(made.map((e) => e.jobs.length)).toEqual([2, 2]);
  });
  it('reuses an idle engine and frees the spare ones', async () => {
    const { made, pool, ask } = setup(3);
    const jobs = [ask(), ask(), ask()];
    made.forEach((e) => e.jobs[0]!());
    await Promise.all(jobs);
    const again = ask();
    expect(made).toHaveLength(3);
    pool.trim();
    // The first engine is busy again and stays; the idle ones go.
    expect(made.map((e) => e.disposed)).toEqual([false, true, true]);
    made[0]!.jobs[1]!();
    await again;
  });
  it('always has at least one engine', () => {
    expect(setup(0).pool.size).toBe(1);
  });
});
