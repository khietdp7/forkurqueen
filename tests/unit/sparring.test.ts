import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BANDS, generateOpponent } from '@/core/matchmaking/match';
import { chooseMove, thinkTimeMs } from '@/core/opponents/choose';
import { limitsFor } from '@/core/opponents/strength';
import { fromFen } from '@/core/engine/position';
import { opponent, scripted } from '../fixtures/helpers';

describe('matchmaking', () => {
  const draw = (n: number) =>
    Array.from({ length: n }, (_, i) => generateOpponent({ rating: 1200, seed: i * 7919 + 1 }));
  it('follows the band distribution', () => {
    const o = draw(4000);
    for (const b of DEFAULT_BANDS) {
      const share = o.filter((x) => x.band === b.label).length / o.length;
      expect(Math.abs(share - b.p)).toBeLessThan(0.03);
    }
    expect(o.every((x) => Math.abs(x.elo - 1200) <= 200)).toBe(true);
  });
  it('is reproducible from its seed and varied across seeds', () => {
    expect(generateOpponent({ rating: 1200, seed: 5 })).toEqual(generateOpponent({ rating: 1200, seed: 5 }));
    const o = draw(200);
    expect(new Set(o.map((x) => x.archetype)).size).toBe(9);
    expect(new Set(o.map((x) => x.name)).size).toBeGreaterThan(120);
  });
  it('avoids meeting the same style twice in a row and respects explicit choices', () => {
    for (let s = 0; s < 100; s++)
      expect(
        generateOpponent({ rating: 900, seed: s, recent: [{ archetype: 'attacker', name: 'x' }] }).archetype,
      ).not.toBe('attacker');
    expect(generateOpponent({ rating: 900, seed: 1, targetElo: 1700, archetype: 'defender' })).toMatchObject({
      elo: 1700,
      archetype: 'defender',
    });
  });
});

describe('opponent limits', () => {
  it('get stricter as strength rises', () => {
    const l = [300, 700, 1100, 1500, 1900, 2300].map(limitsFor);
    for (let i = 1; i < l.length; i++) {
      expect(l[i]!.lapse).toBeLessThan(l[i - 1]!.lapse);
      expect(l[i]!.noise).toBeLessThan(l[i - 1]!.noise);
      expect(l[i]!.nodes).toBeGreaterThan(l[i - 1]!.nodes);
    }
  });
});

describe('move choice', () => {
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3';
  const engine = scripted({
    [fen.split(' ')[0]!]: ['g8f6', 'f8c5', 'd7d6', 'h7h6', 'a7a6', 'f7f6', 'd8h4'].map(
      (m, i) => `info depth 8 multipv ${i + 1} score cp ${-i * 25} nodes 1 pv ${m}`,
    ),
  });
  const pick = (seed: number, x = {}) =>
    chooseMove({
      chess: new Chess(fen),
      position: fromFen(fen),
      history: null,
      opponent: opponent({ seed, ...x }),
      engine,
      book: null,
    });

  it('always returns a legal move and repeats itself for the same seed', async () => {
    for (let s = 1; s < 60; s++) {
      const a = await pick(s, { elo: 300 + s * 30 });
      expect(new Chess(fen).moves({ verbose: true }).some((m) => m.from + m.to === a.uci)).toBe(true);
      expect(await pick(s, { elo: 300 + s * 30 })).toEqual(a);
    }
  });
  it('varies between seeds and plays better when stronger', async () => {
    const cost: Record<string, number> = {
      g8f6: 0,
      f8c5: 25,
      d7d6: 50,
      h7h6: 75,
      a7a6: 100,
      f7f6: 125,
      d8h4: 150,
    };
    const avg = async (elo: number) => {
      let t = 0;
      for (let s = 1; s <= 150; s++) t += cost[(await pick(s * 31, { elo })).uci] ?? 200;
      return t / 150;
    };
    expect(await avg(2300)).toBeLessThan(await avg(700));
    const seen = new Set<string>();
    for (let s = 1; s < 60; s++) seen.add((await pick(s * 17, { elo: 1000 })).uci);
    expect(seen.size).toBeGreaterThan(2);
  });
  it('lets personality show between equal moves', async () => {
    const f = '6k1/5ppp/8/8/3Q4/3q4/5PPP/6K1 w - - 0 1';
    const e = scripted({
      [f.split(' ')[0]!]: ['d4d3', 'd4a4', 'd4d8', 'h2h3'].map(
        (m, i) => `info depth 8 multipv ${i + 1} score cp 0 nodes 1 pv ${m}`,
      ),
    });
    const trades = async (archetype: 'finisher' | 'gambiteer') => {
      let n = 0;
      for (let s = 1; s <= 200; s++)
        if (
          (
            await chooseMove({
              chess: new Chess(f),
              position: fromFen(f),
              history: null,
              opponent: opponent({ seed: s * 13, elo: 1500, archetype }),
              engine: e,
              book: null,
            })
          ).uci === 'd4d3'
        )
          n++;
      return n;
    };
    expect(await trades('finisher')).toBeGreaterThan((await trades('gambiteer')) + 20);
  });
  it('thinks within the clock', () => {
    expect(thinkTimeMs(1, 10_000, 180_000, 1)).toBeLessThanOrEqual(600);
    expect(thinkTimeMs(0, null, null, 0)).toBeGreaterThanOrEqual(250);
  });
});
