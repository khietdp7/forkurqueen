import type { Attempt, Exercise } from '@/types';
import { newReview, schedule } from '@/core/training/srs';
import { db } from '@/services/storage/db';
import { newId } from '@/utils/rng';

export async function recordAttempt(
  profileId: string,
  e: Exercise,
  r: { correct: boolean; hints: number; ms: number; labelled: boolean; sessionId?: string },
): Promise<void> {
  const now = Date.now();
  const attempt: Attempt = {
    id: newId(),
    profileId,
    exerciseId: e.id,
    skill: e.skill,
    themes: e.themes,
    rating: e.rating,
    at: now,
    ...r,
  };
  await db.transaction('rw', [db.attempts, db.reviews, db.exercises], async () => {
    await db.attempts.add(attempt);
    const key = `${profileId}:${e.id}`;
    await db.reviews.put(schedule((await db.reviews.get(key)) ?? newReview(profileId, e.id), r, now));
  });
}
