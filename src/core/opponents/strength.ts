/**
 * Calibration layer: target strength → behavioural limits.
 * Values were tuned with scripts/calibrate.ts (self-play ladder plus Stockfish
 * UCI_Elo anchors). They are estimates, not human-calibrated ratings.
 */
export interface StrengthLimits {
  /** Spread of misjudgement between ordinary moves, centipawns. */
  noise: number;
  /** Chance per move of judging by surface features only. */
  lapse: number;
  /** Search nodes per move. */
  nodes: number;
  bookPlies: number;
  /** Largest deliberate concession outside a lapse, centipawns. */
  maxConcession: number;
}

const TABLE: [number, StrengthLimits][] = [
  [300, { noise: 240, lapse: 0.5, nodes: 3_000, bookPlies: 2, maxConcession: 600 }],
  [600, { noise: 180, lapse: 0.36, nodes: 4_000, bookPlies: 3, maxConcession: 450 }],
  [900, { noise: 130, lapse: 0.25, nodes: 6_000, bookPlies: 5, maxConcession: 340 }],
  [1200, { noise: 95, lapse: 0.17, nodes: 8_000, bookPlies: 7, maxConcession: 250 }],
  [1500, { noise: 66, lapse: 0.105, nodes: 14_000, bookPlies: 10, maxConcession: 180 }],
  [1800, { noise: 44, lapse: 0.06, nodes: 24_000, bookPlies: 14, maxConcession: 130 }],
  [2100, { noise: 26, lapse: 0.03, nodes: 45_000, bookPlies: 18, maxConcession: 85 }],
  [2400, { noise: 10, lapse: 0.008, nodes: 100_000, bookPlies: 22, maxConcession: 45 }],
];

export const MIN_ELO = 300;
export const MAX_ELO = 2400;
export const clampElo = (e: number) => Math.round(Math.min(MAX_ELO, Math.max(MIN_ELO, e)));

export function limitsFor(elo: number): StrengthLimits {
  const e = clampElo(elo);
  const hi = TABLE.findIndex(([x]) => x >= e);
  if (hi <= 0) return TABLE[0]![1];
  const [x0, a] = TABLE[hi - 1]!;
  const [x1, b] = TABLE[hi]!;
  const t = (e - x0) / (x1 - x0);
  const mix = (k: keyof StrengthLimits) => a[k] + (b[k] - a[k]) * t;
  return {
    noise: mix('noise'),
    lapse: mix('lapse'),
    nodes: Math.round(mix('nodes')),
    bookPlies: Math.round(mix('bookPlies')),
    maxConcession: mix('maxConcession'),
  };
}
