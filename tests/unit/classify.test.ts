import { describe, expect, it } from 'vitest';
import { classify, type ClassifyInput, gameAccuracy, moveAccuracy } from '@/core/classification/classify';
import { expectedScore, formatScore } from '@/core/engine/score';

const base: ClassifyInput = {
  expectedBefore: 0.55,
  expectedAfter: 0.55,
  expectedSecond: 0.53,
  playedIsBest: false,
  legalMoves: 30,
  inBook: false,
  opponentLoss: 0,
  sacrifice: 0,
  isRecapture: false,
  verified: true,
};
const c = (x: Partial<ClassifyInput>) => classify({ ...base, ...x });

describe('expected score', () => {
  it('is symmetric and monotonic', () => {
    expect(expectedScore({ kind: 'cp', cp: 0 }, 'w')).toBe(0.5);
    expect(
      expectedScore({ kind: 'cp', cp: 120 }, 'w') + expectedScore({ kind: 'cp', cp: 120 }, 'b'),
    ).toBeCloseTo(1);
    expect(expectedScore({ kind: 'cp', cp: 300 }, 'w')).toBeGreaterThan(
      expectedScore({ kind: 'cp', cp: 200 }, 'w'),
    );
  });
  it('keeps mate separate from centipawns', () => {
    expect(expectedScore({ kind: 'mate', moves: 3, winner: 'b' }, 'w')).toBe(0);
    expect(formatScore({ kind: 'mate', moves: 3, winner: 'b' })).toBe('-M3');
    expect(formatScore({ kind: 'cp', cp: -4 })).toBe('0.0');
  });
});

describe('classification', () => {
  it.each([
    [0.55, 'best'],
    [0.54, 'excellent'],
    [0.51, 'good'],
    [0.47, 'inaccuracy'],
    [0.4, 'mistake'],
    [0.3, 'blunder'],
  ])('after %f from 0.55 is %s', (after, label) => expect(c({ expectedAfter: after })).toBe(label));

  it('never criticises a forced move', () => expect(c({ legalMoves: 1, expectedAfter: 0.1 })).toBe('forced'));
  it('does not excuse a losing move because it is in a book', () => {
    expect(c({ inBook: true, expectedAfter: 0.54 })).toBe('book');
    expect(c({ inBook: true, expectedAfter: 0.3 })).toBe('blunder');
  });
  it('is lenient in decided positions', () => {
    // +15 to +9 is a big centipawn drop and a tiny practical one.
    const e = (cp: number) => expectedScore({ kind: 'cp', cp }, 'w');
    expect(c({ expectedBefore: e(1500), expectedAfter: e(900) })).toBe('excellent');
    expect(c({ expectedBefore: e(-900), expectedAfter: e(-1500) })).toBe('excellent');
  });
  it('calls a returned gift a missed chance', () => {
    expect(c({ opponentLoss: 0.25, expectedBefore: 0.75, expectedAfter: 0.5 })).toBe('miss');
    expect(c({ opponentLoss: 0.25, expectedBefore: 0.75, expectedAfter: 0.2 })).toBe('blunder');
  });
  it('requires a verified, meaningful, hard-to-replace sacrifice for brilliant', () => {
    const s = {
      playedIsBest: true,
      sacrifice: 3,
      expectedBefore: 0.7,
      expectedAfter: 0.7,
      expectedSecond: 0.5,
    };
    expect(c(s)).toBe('brilliant');
    expect(c({ ...s, verified: false })).toBe('best');
    expect(c({ ...s, sacrifice: 1 })).toBe('great');
    expect(c({ ...s, expectedSecond: 0.95, expectedBefore: 0.99, expectedAfter: 0.99 })).toBe('best');
    expect(c({ ...s, expectedBefore: 0.3, expectedAfter: 0.3, expectedSecond: 0.2 })).toBe('best');
  });
  it('does not call an obvious recapture great', () => {
    const g = { playedIsBest: true, expectedSecond: 0.2 };
    expect(c(g)).toBe('great');
    expect(c({ ...g, isRecapture: true })).toBe('best');
  });
});

describe('accuracy', () => {
  it('is 100 without loss and withheld for tiny samples', () => {
    expect(moveAccuracy(0)).toBe(100);
    expect(gameAccuracy([100, 100])).toBeNull();
    expect(gameAccuracy(Array(10).fill(100))).toBe(100);
  });
  it('shows a collapse without erasing good play', () => {
    const v = [...Array(19).fill(98), 10];
    const a = gameAccuracy(v)!;
    expect(a).toBeGreaterThan(75);
    expect(a).toBeLessThan(94);
  });
});
