import type { Color, Score } from '@/types';

/**
 * Expected score: our own logistic mapping from centipawns to "points a human expects".
 * SCALE 230 gives +1.00 → 61%, +3.00 → 79%, +9.00 → 98%. See INTELLIGENCE.md.
 */
const SCALE = 230;

export function expectedScore(score: Score, side: Color): number {
  const white =
    score.kind === 'mate' ? (score.winner === 'w' ? 1 : 0) : 1 / (1 + Math.exp(-score.cp / SCALE));
  return side === 'w' ? white : 1 - white;
}

/** A sortable number for the given side. Only for ordering and bars, never for display. */
export function orderValue(score: Score, side: Color): number {
  const w =
    score.kind === 'mate' ? (score.winner === 'w' ? 1 : -1) * (100_000 - score.moves * 100) : score.cp;
  return side === 'w' ? w : -w;
}

export function formatScore(s: Score): string {
  if (s.kind === 'mate') return s.moves === 0 ? '#' : `${s.winner === 'w' ? '' : '-'}M${s.moves}`;
  const v = (Math.abs(s.cp) / 100).toFixed(1);
  return v === '0.0' ? '0.0' : (s.cp > 0 ? '+' : '−') + v;
}

export const mateFor = (s: Score, side: Color): number | null =>
  s.kind === 'mate' && s.winner === side ? s.moves : null;
