import type { Exercise, Game, GameAnalysis, MoveAnalysis } from '@/types';
import { fenBefore } from '../chess/game';
import { isSerious } from '../classification/classify';
import { expectedScore, mateFor } from '../engine/score';
import { MOTIF_INFO } from '../coaching/coach';
import { skillOfMistake } from '../player-model/evidence';

/** Rough difficulty: longer lines, quiet key moves and defensive tasks are harder. Not human-calibrated. */
export function estimateDifficulty(o: {
  plies: number;
  quiet: boolean;
  defensive: boolean;
  gap: number;
  legal?: number;
}): number {
  const r =
    750 + (o.plies - 1) * 170 + (o.quiet ? 380 : 0) + (o.defensive ? 200 : 0) - Math.min(250, o.gap * 350);
  return Math.round(Math.max(400, Math.min(2300, r)) / 10) * 10;
}

/**
 * A mistake becomes an exercise only when a deeper search verified it and the answer can be
 * graded fairly: a clear gap to the third-best option, with near-equal second moves accepted.
 */
export function exerciseFromMistake(game: Game, m: MoveAnalysis): Exercise | null {
  if (!m.verified || !m.bestUci || !isSerious(m.classification) || m.color !== game.playerColor) return null;
  const lines = m.altLines;
  const e = (i: number) => (lines[i] ? expectedScore(lines[i]!.score, m.color) : 0);
  const accepted = lines
    .slice(1)
    .filter((_, i) => e(0) - e(i + 1) < 0.03)
    .map((l) => l.uci[0]!);
  const next = lines.findIndex((_, i) => i > 0 && e(0) - e(i) >= 0.03);
  const gap = next < 0 ? 0 : e(0) - e(next);
  // Every listed line is equally good: there may be more, so a "wrong" verdict would be unfair.
  if (lines.length > 1 && (next < 0 || gap < 0.06)) return null;
  if (accepted.includes(m.uci)) return null;
  const { skill, motif } = skillOfMistake(m);
  const mate = mateFor(lines[0]?.score ?? m.scoreBefore, m.color);
  const quiet = !/[x+#]/.test(m.bestSan ?? '');
  const defensive = m.expectedBefore < 0.45;
  return {
    id: `mistake:${game.id}:${m.ply}`,
    profileId: game.profileId,
    kind: defensive ? 'defense' : 'best-move',
    origin: 'mistake',
    fen: fenBefore(game, m.ply),
    solution: [m.bestUci],
    accepted,
    themes: [motif ? MOTIF_INFO[motif].name : skill, ...(mate ? ['mate'] : [])],
    skill,
    rating: estimateDifficulty({ plies: mate ? Math.min(5, mate) : 1, quiet, defensive, gap }),
    gameId: game.id,
    ply: m.ply,
    playedUci: m.uci,
    createdAt: Date.now(),
  };
}

export const exercisesFromGame = (game: Game, an: GameAnalysis): Exercise[] =>
  an.moves.flatMap((m) => exerciseFromMistake(game, m) ?? []);
