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
  [300, { noise: 700, lapse: 0.8, nodes: 3000, bookPlies: 2, maxConcession: 2000 }],
  [600, { noise: 400, lapse: 0.52, nodes: 4000, bookPlies: 3, maxConcession: 1100 }],
  [900, { noise: 228, lapse: 0.32, nodes: 6000, bookPlies: 5, maxConcession: 620 }],
  [1200, { noise: 142, lapse: 0.21, nodes: 8000, bookPlies: 7, maxConcession: 350 }],
  [1500, { noise: 92, lapse: 0.128, nodes: 14000, bookPlies: 10, maxConcession: 230 }],
  [1800, { noise: 56, lapse: 0.07, nodes: 24000, bookPlies: 14, maxConcession: 150 }],
  [2100, { noise: 27, lapse: 0.028, nodes: 50000, bookPlies: 18, maxConcession: 85 }],
  [2400, { noise: 8, lapse: 0.005, nodes: 120000, bookPlies: 22, maxConcession: 40 }],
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
