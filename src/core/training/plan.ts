import type {
  Attempt,
  Difficulty,
  Exercise,
  Pace,
  PlayerProfile,
  ReviewState,
  SessionItem,
  SkillId,
  TrainingSession,
} from '@/types';
import { createRng } from '@/utils/rng';
import { SKILL_IDS, SKILLS } from '../player-model/evidence';
import type { SkillAssessment } from '../player-model/assess';
import { isDue } from './srs';

/** Recommendation weights. Initial hypotheses; documented in INTELLIGENCE.md. */
export const WEIGHTS = {
  frequency: 0.25,
  severity: 0.2,
  recent: 0.15,
  exerciseFailures: 0.15,
  retention: 0.1,
  goals: 0.1,
  variety: 0.05,
};

export interface PlanInput {
  profile: PlayerProfile;
  minutes: number;
  pace: Pace;
  difficulty: Difficulty;
  focus: SkillId | 'auto';
  established: SkillAssessment[];
  form: SkillAssessment[];
  exercises: Exercise[];
  reviews: ReviewState[];
  attempts: Attempt[];
  rating: number;
  now: number;
  seed: number;
}

export interface SkillPriority {
  skill: SkillId;
  score: number;
  reason: string;
}

/** Exercises that train a skill which has few or none of its own. */
export const RELATED: Partial<Record<SkillId, SkillId[]>> = {
  material: ['threats', 'tactics'],
  time: ['tactics', 'threats'],
  'king-safety': ['defense', 'threats'],
  calculation: ['tactics'],
  conversion: ['endgame', 'tactics'],
};

const clamp = (x: number) => Math.max(0, Math.min(1, x));

export function skillPriorities(
  p: Pick<PlanInput, 'profile' | 'established' | 'form' | 'reviews' | 'attempts' | 'exercises' | 'now'>,
): SkillPriority[] {
  const skillOf = new Map(p.exercises.map((e) => [e.id, e.skill]));
  return SKILL_IDS.map((skill) => {
    const s = p.established.find((x) => x.skill === skill);
    const f = p.form.find((x) => x.skill === skill);
    const trust = s && s.confidence !== 'insufficient' ? s.effectiveN / (s.effectiveN + 10) : 0;
    const tries = p.attempts.filter((a) => a.skill === skill).slice(-30);
    const failed = tries.filter((a) => !a.correct || a.hints > 0).length;
    const reviews = p.reviews.filter((r) => skillOf.get(r.exerciseId) === skill);
    const overdue = reviews.filter((r) => isDue(r, p.now)).length;
    const lastSeen = Math.max(0, ...tries.map((a) => a.at));
    const failures = s && s.opportunities ? 1 - s.rate : 0;
    const perFailure =
      s && s.opportunities > s.successes ? (s.costPerGame * s.games) / (s.opportunities - s.successes) : 0;
    const parts = {
      frequency: trust * clamp(failures / 0.5),
      severity: trust * clamp(perFailure / 0.3),
      recent: trust * clamp((f?.costPerGame ?? 0) / 0.4),
      exerciseFailures: tries.length ? clamp(failed / tries.length) * (tries.length / (tries.length + 4)) : 0,
      retention: reviews.length ? overdue / reviews.length : 0,
      goals: p.profile.goals.includes(skill) ? 1 : 0,
      variety: clamp((p.now - lastSeen) / (7 * 86_400_000)),
    };
    const score = (Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]).reduce(
      (t, k) => t + WEIGHTS[k] * parts[k],
      0,
    );
    const name = SKILLS[skill].name.toLowerCase();
    const reason =
      trust && s && s.costPerGame > 0.05
        ? `${SKILLS[skill].name} costs you about ${s.costPerGame.toFixed(2)} points a game, seen in ${s.games} games.`
        : parts.exerciseFailures > 0.3
          ? `You missed ${failed} of your last ${tries.length} ${name} exercises.`
          : parts.goals
            ? `${SKILLS[skill].name} is one of your goals.`
            : `Broad practice while your profile takes shape.`;
    return { skill, score, reason };
  }).sort((a, b) => b.score - a.score);
}

const PACE: Record<Pace, { secondsPer: number; stretch: number }> = {
  relaxed: { secondsPer: 100, stretch: -120 },
  balanced: { secondsPer: 75, stretch: 0 },
  intensive: { secondsPer: 55, stretch: 60 },
  competitive: { secondsPer: 60, stretch: 140 },
};
export const DIFFICULTY_RATING: Record<Exclude<Difficulty, 'auto'>, number> = {
  foundation: 550,
  beginner: 800,
  developing: 1100,
  intermediate: 1400,
  advanced: 1750,
  expert: 2050,
};

/** Target exercise rating: starts near playing strength, then follows recent unassisted results. */
export function targetRating(
  rating: number,
  attempts: Attempt[],
  difficulty: Difficulty,
  pace: Pace,
): number {
  if (difficulty !== 'auto') return DIFFICULTY_RATING[difficulty];
  let r = Math.min(2000, Math.max(500, rating));
  for (const a of attempts.slice(-60)) {
    const e = 1 / (1 + 10 ** ((a.rating - r) / 400));
    r += 24 * ((a.correct ? (a.hints ? 0.4 : 1) : 0) - e);
  }
  return Math.round(Math.min(2300, Math.max(450, r - 80 + PACE[pace].stretch)));
}

export function buildSession(p: PlanInput): Omit<TrainingSession, 'id'> {
  const rng = createRng(p.seed);
  const target = targetRating(p.rating, p.attempts, p.difficulty, p.pace);
  const slots = Math.max(3, Math.round((p.minutes * 60) / PACE[p.pace].secondsPer));
  const priorities = skillPriorities(p);
  const why = new Map(priorities.map((x) => [x.skill, x.reason]));
  const review = new Map(p.reviews.map((r) => [r.exerciseId, r]));
  const used = new Set<string>();
  const items: SessionItem[] = [];
  const add = (e: Exercise, reason: string) => {
    if (used.has(e.id) || items.length >= slots) return;
    used.add(e.id);
    items.push({ exerciseId: e.id, exercise: e, reason });
  };
  const inFocus = (e: Exercise) =>
    p.focus === 'auto' || e.skill === p.focus || !!RELATED[p.focus]?.includes(e.skill);

  // 1. Due reviews, at most 40% of the session.
  const due = p.exercises
    .filter((e) => inFocus(e) && review.has(e.id) && isDue(review.get(e.id)!, p.now))
    .sort((a, b) => review.get(a.id)!.dueAt - review.get(b.id)!.dueAt);
  due
    .slice(0, Math.ceil(slots * 0.4))
    .forEach((e) =>
      add(
        e,
        review.get(e.id)!.lapses
          ? 'You missed this one before and it is due again.'
          : 'Due for review, to check it stuck.',
      ),
    );

  // 2. Fresh personal mistakes, at most a third.
  const mistakes = p.exercises
    .filter((e) => e.origin === 'mistake' && !review.has(e.id) && inFocus(e))
    .sort(
      (a, b) =>
        (why.has(b.skill) ? rank(priorities, a.skill) - rank(priorities, b.skill) : 0) ||
        b.createdAt - a.createdAt,
    );
  mistakes
    .slice(0, Math.ceil(slots / 3))
    .forEach((e) => add(e, 'From one of your own games. Beat your past self.'));

  // 3. New material near the target level, drawn by priority with some variety.
  const fresh = p.exercises.filter((e) => e.origin !== 'mistake' && !review.has(e.id) && inFocus(e));
  const window = (w: number) => fresh.filter((e) => !used.has(e.id) && Math.abs(e.rating - target) <= w);
  // A skill inherits most of the urgency of the skill it helps with, and the reason along with it.
  const lead = new Map(
    priorities.map((x) => {
      const via = priorities.find((y) => RELATED[y.skill]?.includes(x.skill) && y.score * 0.8 > x.score);
      return [
        x.skill,
        via ? { score: via.score * 0.8, reason: `${via.reason} This kind of position trains it.` } : x,
      ] as const;
    }),
  );
  const fits = (e: Exercise) => (e.skill === p.focus ? 1 : 0.4);
  while (items.length < slots) {
    let pool = window(150);
    if (pool.length < 5) pool = window(350);
    if (!pool.length) pool = window(3000);
    if (!pool.length) break;
    const e = rng.weighted(
      pool,
      (x) =>
        (p.focus === 'auto' ? 0.02 + lead.get(x.skill)!.score ** 2 : fits(x)) *
        (1 / (1 + Math.abs(x.rating - target) / 150)),
    );
    add(
      e,
      p.focus === 'auto'
        ? lead.get(e.skill)!.reason
        : `You chose to work on ${SKILLS[p.focus].name.toLowerCase()}.`,
    );
  }

  // Easy start, hardest late but not last.
  const sorted = items.sort((a, b) => a.exercise.rating - b.exercise.rating);
  if (sorted.length > 3) sorted.push(...sorted.splice(1, 1));
  const top = priorities[0]!;
  return {
    profileId: p.profile.id,
    createdAt: p.now,
    minutes: p.minutes,
    pace: p.pace,
    difficulty: p.difficulty,
    focus: p.focus,
    items: sorted,
    closing:
      p.minutes >= 15
        ? {
            label: 'Play one independent sparring game',
            to: '/sparring',
            reason: `Exercises only count once they show up in games. Watch for ${SKILLS[p.focus === 'auto' ? top.skill : p.focus].plain}.`,
          }
        : null,
  };
}

const rank = (p: SkillPriority[], s: SkillId) => p.findIndex((x) => x.skill === s);

/** Exercise success versus the same skill in real games: does training transfer? */
export function transferGap(skill: SkillId, attempts: Attempt[], competitive: SkillAssessment | undefined) {
  const t = attempts.filter((a) => a.skill === skill);
  if (t.length < 12 || !competitive || competitive.confidence === 'insufficient') return null;
  const training = t.filter((a) => a.correct && !a.hints).length / t.length;
  const gap = training - competitive.rate;
  return { skill, training, games: competitive.rate, gap, notable: gap > 0.2 };
}
