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
  [300, { noise: 420, lapse: 0.539, nodes: 4000, bookPlies: 3, maxConcession: 1160 }],
  [600, { noise: 324, lapse: 0.431, nodes: 5000, bookPlies: 4, maxConcession: 887 }],
  [900, { noise: 240, lapse: 0.334, nodes: 6000, bookPlies: 5, maxConcession: 654 }],
  [1200, { noise: 142, lapse: 0.205, nodes: 8500, bookPlies: 7, maxConcession: 360 }],
  [1500, { noise: 92, lapse: 0.128, nodes: 14000, bookPlies: 10, maxConcession: 230 }],
  [1800, { noise: 64, lapse: 0.083, nodes: 22000, bookPlies: 13, maxConcession: 168 }],
  [2100, { noise: 34, lapse: 0.04, nodes: 45000, bookPlies: 16, maxConcession: 100 }],
  [2400, { noise: 14, lapse: 0.012, nodes: 100000, bookPlies: 20, maxConcession: 66 }],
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
