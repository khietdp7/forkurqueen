import type { Game, PlayerProfile } from '@/types';
import { resultFor } from '../chess/game';

export interface RatingEstimate {
  rating: number;
  /** ± one standard deviation, Glicko style. */
  deviation: number;
  games: number;
  history: { at: number; rating: number; gameId: string }[];
  basis: string;
}

const Q = Math.log(10) / 400;
/** Opponent strengths are themselves estimates, so every opponent carries this deviation. */
const OPPONENT_RD = 120;
const MIN_RD = 55;

const EXPERIENCE_START = { new: 500, casual: 850, club: 1300, strong: 1750, expert: 2100 } as const;

/** Only unassisted games against generated opponents, from the normal start, are rated. */
export const countsForRating = (g: Game) =>
  !!g.opponent &&
  ['sparring', 'sparring-blind', 'diagnostic', 'adaptive'].includes(g.source) &&
  !(g.assistance && g.assistance.hints + g.assistance.takebacks + g.assistance.interventions > 0) &&
  resultFor(g) !== null;

export function startingRating(p: PlayerProfile): { rating: number; deviation: number; basis: string } {
  const r = p.chesscomRatings ?? {};
  const imported = r.rapid ?? r.blitz ?? r.classical ?? r.bullet ?? r.daily;
  if (imported) return { rating: imported, deviation: 150, basis: 'your Chess.com rating' };
  if (p.selfRating) return { rating: p.selfRating, deviation: 220, basis: 'the rating you entered' };
  return { rating: EXPERIENCE_START[p.experience], deviation: 320, basis: 'your experience level' };
}

/** Glicko-1, replayed from stored games so deletes, restores and re-imports stay consistent. */
export function sparringRating(p: PlayerProfile, games: Game[]): RatingEstimate {
  const start = startingRating(p);
  let r = start.rating;
  let rd = start.deviation;
  const history: RatingEstimate['history'] = [];
  const rated = games.filter(countsForRating).sort((a, b) => a.playedAt - b.playedAt);
  for (const g of rated) {
    const res = resultFor(g);
    const s = res === 'win' ? 1 : res === 'draw' ? 0.5 : 0;
    const gRd = 1 / Math.sqrt(1 + (3 * Q * Q * OPPONENT_RD ** 2) / Math.PI ** 2);
    const e = 1 / (1 + 10 ** ((-gRd * (r - g.opponent!.elo)) / 400));
    const d2 = 1 / (Q * Q * gRd * gRd * e * (1 - e));
    const denom = 1 / rd ** 2 + 1 / d2;
    r += (Q / denom) * gRd * (s - e);
    rd = Math.max(MIN_RD, Math.sqrt(1 / denom));
    history.push({ at: g.playedAt, rating: Math.round(r), gameId: g.id });
  }
  return {
    rating: Math.round(Math.max(100, r)),
    deviation: Math.round(rd),
    games: rated.length,
    history,
    basis: rated.length ? `${rated.length} sparring ${rated.length === 1 ? 'game' : 'games'}` : start.basis,
  };
}
