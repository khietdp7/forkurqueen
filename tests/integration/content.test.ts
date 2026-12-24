/** Every position shipped with the app is checked: legal, and with the promised answer or result. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { phaseOf, playUci, validateFen } from '@/core/chess/game';
import { turnOf } from '@/core/chess/board';
import { Engine } from '@/core/engine/engine';
import { fromFen } from '@/core/engine/position';
import { expectedScore } from '@/core/engine/score';
import { ARENAS, ENDGAMES } from '@/data/endgames';
import { LESSONS, stepFen } from '@/data/lessons';
import puzzles from '@/data/puzzles.json';
import { threatsAgainst } from '@/core/tactics/motifs';
import { nodeTransport } from '../../scripts/node-engine';

let engine: Engine;
beforeAll(async () => {
  engine = new Engine(nodeTransport);
  await engine.init();
});
afterAll(() => engine.dispose());
const evaluate = async (fen: string, nodes = 200_000) =>
  (await engine.evaluate(fromFen(fen), { nodes, multipv: 1 })).lines[0]!;

describe('lessons', () => {
  const steps = LESSONS.flatMap((l) => l.steps.map((s, i) => ({ name: `${l.id} ${i + 1}`, s })));
  it.each(steps)(
    '$name: accepted answers are legal and as good as the engine’s choice',
    async ({ s }) => {
      const fen = stepFen(s);
      expect(validateFen(fen)).toBeNull();
      const side = turnOf(fen);
      const best = expectedScore((await evaluate(fen)).score, side);
      for (const san of s.ask?.answers ?? []) {
        const c = new Chess(fen);
        expect(c.move(san).san).toBe(san);
        const after = c.isCheckmate() ? 1 : expectedScore((await evaluate(c.fen())).score, side);
        expect(best - after, san).toBeLessThan(0.06);
      }
    },
    20_000,
  );
});

describe('practice positions', () => {
  it.each(ENDGAMES)(
    '$id has the promised result',
    async ({ fen, goal }) => {
      expect(validateFen(fen)).toBeNull();
      const e = expectedScore((await evaluate(fen, 400_000)).score, turnOf(fen));
      if (goal === 'win') expect(e).toBeGreaterThan(0.85);
      else expect(e).toBeGreaterThan(0.4);
      if (goal === 'draw') expect(e).toBeLessThan(0.6);
    },
    20_000,
  );
  it.each(ARENAS)(
    '$id is playable for the side it is given to',
    async ({ moves, color, goal }) => {
      const c = new Chess();
      moves.split(' ').forEach((m) => c.move(m));
      const e = expectedScore((await evaluate(c.fen())).score, color);
      expect(e).toBeGreaterThan(goal === 'win' ? 0.4 : 0.35);
    },
    20_000,
  );
});

describe('puzzle set', () => {
  it('labels king safety, opening and calculation puzzles truthfully, with enough of each', () => {
    const of = (skill: string) => puzzles.filter((p) => p.skill === skill);
    for (const p of of('king-safety')) {
      expect(threatsAgainst(p.fen, turnOf(p.fen))[0]?.kind, p.id).toBe('mate');
      const c = new Chess(p.fen);
      playUci(c, p.solution[0]!);
      expect(
        c.moves().some((san) => san.endsWith('#')),
        `${p.id} still allows mate`,
      ).toBe(false);
    }
    for (const p of of('opening')) {
      const [, side, , , , move] = p.fen.split(' ');
      expect(phaseOf(p.fen, Number(move) * 2 - (side === 'w' ? 1 : 0)), p.id).toBe('opening');
    }
    for (const p of of('calculation')) {
      const m = playUci(new Chess(p.fen), p.solution[0]!)!;
      expect(m.san, p.id).not.toMatch(/[x+#=]/);
    }
    for (const s of ['king-safety', 'opening', 'calculation'])
      expect(of(s).length, s).toBeGreaterThanOrEqual(20);
  });
  it('contains only legal, unique, complete puzzles', () => {
    expect(new Set(puzzles.map((p) => p.id)).size).toBe(puzzles.length);
    for (const p of puzzles) {
      expect(validateFen(p.fen), p.id).toBeNull();
      const c = new Chess(p.fen);
      expect(p.solution.length % 2, p.id).toBe(1);
      for (const u of p.solution) expect(playUci(c, u), `${p.id} ${u}`).not.toBeNull();
      for (const u of p.accepted) expect(playUci(new Chess(p.fen), u), `${p.id} ${u}`).not.toBeNull();
    }
  });
});
