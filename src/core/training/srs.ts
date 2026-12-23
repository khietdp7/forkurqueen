import type { Attempt, ReviewState } from '@/types';

const DAY = 86_400_000;
/** Days until the next review for each box. */
export const INTERVALS = [0, 1, 3, 7, 16, 35, 80];

export const newReview = (profileId: string, exerciseId: string): ReviewState => ({
  id: `${profileId}:${exerciseId}`,
  profileId,
  exerciseId,
  box: 0,
  dueAt: 0,
  lastAt: 0,
  attempts: 0,
  independentSuccesses: 0,
  lapses: 0,
});

/**
 * Leitner-style scheduling. Hints hold an item in place; failure drops it two boxes.
 * Repeating an exercise before it is due never promotes it, so cramming cannot fake mastery.
 */
export function schedule(r: ReviewState, a: Pick<Attempt, 'correct' | 'hints'>, now: number): ReviewState {
  const early = r.attempts > 0 && now < r.dueAt;
  let box = r.box;
  if (!a.correct) box = Math.max(0, r.box - 2);
  else if (!a.hints && !early) box = Math.min(INTERVALS.length - 1, r.box + 1);
  const wait = a.correct ? Math.max(1, INTERVALS[box]!) : 0.5;
  return {
    ...r,
    box,
    dueAt: a.correct && early ? Math.max(r.dueAt, now) : now + wait * DAY,
    lastAt: now,
    attempts: r.attempts + 1,
    independentSuccesses: r.independentSuccesses + (a.correct && !a.hints && !early ? 1 : 0),
    lapses: r.lapses + (a.correct ? 0 : 1),
  };
}

export const isDue = (r: ReviewState, now: number) => r.dueAt <= now;
