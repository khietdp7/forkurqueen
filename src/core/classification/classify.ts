import type { MoveClass } from '@/types';

/** Bump when any analytical rule changes; older analyses are then offered for reprocessing. */
export const ANALYSIS_VERSION = 1;

export const THRESHOLDS = {
  best: 0.005,
  excellent: 0.02,
  good: 0.05,
  inaccuracy: 0.1,
  mistake: 0.2,
} as const;

export interface ClassifyInput {
  expectedBefore: number;
  expectedAfter: number;
  /** Expected score of the second-best move, if there is one. */
  expectedSecond: number | null;
  playedIsBest: boolean;
  legalMoves: number;
  inBook: boolean;
  /** Expected score the opponent gave away on the previous move. */
  opponentLoss: number;
  /** Net material offered: positive when the move leaves material en prise and the line confirms it. */
  sacrifice: number;
  isRecapture: boolean;
  verified: boolean;
}

export const lossOf = (x: Pick<ClassifyInput, 'expectedBefore' | 'expectedAfter' | 'playedIsBest'>) =>
  x.playedIsBest ? 0 : Math.max(0, x.expectedBefore - x.expectedAfter);

export function classify(x: ClassifyInput): MoveClass {
  const loss = lossOf(x);
  if (x.legalMoves === 1) return 'forced';
  if (x.inBook && loss < THRESHOLDS.good + 0.01) return 'book';

  if (loss < THRESHOLDS.best) {
    const second = x.expectedSecond;
    const gap = second === null ? 0 : x.expectedBefore - second;
    const contested = x.expectedBefore < 0.97 && x.expectedBefore > 0.03;
    if (
      x.verified &&
      x.sacrifice >= 2 &&
      x.expectedAfter >= 0.5 &&
      (second === null || second < 0.9) &&
      gap > 0.02
    )
      return 'brilliant';
    if (x.verified && gap >= 0.15 && contested && !x.isRecapture) return 'great';
    return 'best';
  }
  if (loss < THRESHOLDS.excellent) return 'excellent';
  if (loss < THRESHOLDS.good) return 'good';
  // The opponent erred and we handed it straight back without ending up worse than before.
  if (x.opponentLoss >= 0.1 && loss >= 0.1 && x.expectedAfter >= 0.4) return 'miss';
  if (loss < THRESHOLDS.inaccuracy) return 'inaccuracy';
  if (loss < THRESHOLDS.mistake) return 'mistake';
  return 'blunder';
}

/** Move accuracy: 100 at no loss, ~64 after losing 0.10, ~11 after losing 0.50. */
export const moveAccuracy = (loss: number) => 100 * Math.exp(-4.5 * loss);

/**
 * Game accuracy = 70% average move + 30% average of the worst quarter, so one collapse
 * is visible but does not erase forty good moves. Null below five scored moves.
 */
export function gameAccuracy(values: number[]): number | null {
  if (values.length < 5) return null;
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const worst = [...values].sort((a, b) => a - b).slice(0, Math.max(1, Math.ceil(values.length / 4)));
  return 0.7 * mean(values) + 0.3 * mean(worst);
}

export const isError = (c: MoveClass) =>
  c === 'inaccuracy' || c === 'mistake' || c === 'blunder' || c === 'miss';
export const isSerious = (c: MoveClass) => c === 'mistake' || c === 'blunder' || c === 'miss';
