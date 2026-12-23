import { describe, expect, it } from 'vitest';
import { assess } from '@/core/player-model/assess';
import { buildSession, skillPriorities, targetRating, transferGap, WEIGHTS } from '@/core/training/plan';
import { newReview, schedule } from '@/core/training/srs';
import type { Attempt, Exercise, SkillId } from '@/types';
import { opp, profile } from '../fixtures/helpers';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const ex = (id: string, skill: SkillId, rating = 1000, x: Partial<Exercise> = {}): Exercise => ({
  id,
  profileId: '',
  kind: 'best-move',
  origin: 'puzzle',
  fen: '',
  solution: ['e2e4'],
  accepted: [],
  themes: [],
  skill,
  rating,
  createdAt: 0,
  ...x,
});
const att = (x: Partial<Attempt>): Attempt => ({
  id: 'a',
  profileId: 'p1',
  exerciseId: 'e',
  skill: 'tactics',
  themes: [],
  rating: 1000,
  correct: true,
  hints: 0,
  ms: 1,
  at: NOW,
  labelled: false,
  ...x,
});
const weakTactics = Array.from({ length: 45 }, (_, i) =>
  opp({
    id: `g${i % 15}:${i}`,
    gameId: `g${i % 15}`,
    skill: 'tactics',
    success: i % 3 === 0,
    cost: i % 3 ? 0.3 : 0,
    playedAt: NOW,
  }),
);

describe('spaced repetition', () => {
  it('spaces out after unaided success', () => {
    let r = schedule(newReview('p1', 'e'), { correct: true, hints: 0 }, NOW);
    expect(r.box).toBe(1);
    r = schedule(r, { correct: true, hints: 0 }, r.dueAt);
    expect(r.box).toBe(2);
    expect(r.dueAt - r.lastAt).toBe(3 * DAY);
  });
  it('does not reward cramming or hints', () => {
    const r = schedule(newReview('p1', 'e'), { correct: true, hints: 0 }, NOW);
    let c = r;
    for (let i = 0; i < 5; i++) c = schedule(c, { correct: true, hints: 0 }, NOW + i * 1000);
    expect(c.box).toBe(1);
    expect(c.independentSuccesses).toBe(1);
    expect(c.dueAt).toBe(r.dueAt);
    expect(schedule(r, { correct: true, hints: 1 }, r.dueAt).box).toBe(1);
  });
  it('brings failures back soon', () => {
    const r = schedule({ ...newReview('p1', 'e'), box: 4 }, { correct: false, hints: 0 }, NOW);
    expect(r).toMatchObject({ box: 2, lapses: 1 });
    expect(r.dueAt - NOW).toBeLessThan(DAY);
  });
});

describe('session planning', () => {
  const base = {
    profile: profile(),
    minutes: 10,
    pace: 'balanced' as const,
    difficulty: 'auto' as const,
    focus: 'auto' as const,
    established: assess(weakTactics, { now: NOW }),
    form: assess(weakTactics, { now: NOW, perspective: 'form' }),
    reviews: [],
    attempts: [],
    rating: 1000,
    now: NOW,
    seed: 3,
    exercises: [
      ...Array.from({ length: 60 }, (_, i) => ex(`t${i}`, 'tactics', 700 + i * 12)),
      ...Array.from({ length: 60 }, (_, i) => ex(`d${i}`, 'endgame', 700 + i * 12)),
    ],
  };
  it('weights add up to one', () => expect(Object.values(WEIGHTS).reduce((a, b) => a + b)).toBeCloseTo(1));
  it('puts the demonstrated weakness first and says why', () => {
    const p = skillPriorities(base);
    expect(p[0]!.skill).toBe('tactics');
    expect(p[0]!.reason).toMatch(/15 games/);
    const s = buildSession({ ...base, minutes: 30 });
    const t = s.items.filter((i) => i.exercise.skill === 'tactics').length;
    expect(t).toBeGreaterThan(s.items.length / 2);
    expect(s.items.every((i) => i.reason.length > 10)).toBe(true);
  });
  it('fills the time budget without repeats', () => {
    const short = buildSession({ ...base, minutes: 5 });
    const long = buildSession({ ...base, minutes: 30 });
    expect(short.items).toHaveLength(4);
    expect(long.items).toHaveLength(24);
    expect(new Set(long.items.map((i) => i.exerciseId)).size).toBe(24);
  });
  it('mixes due reviews and own mistakes, and leaves out reviews that are not due', () => {
    const mine = ex('mistake:g:1', 'tactics', 1000, { origin: 'mistake' });
    const s = buildSession({
      ...base,
      exercises: [...base.exercises, mine],
      reviews: [
        { ...newReview('p1', 't1'), dueAt: NOW - 1, lapses: 1 },
        { ...newReview('p1', 't2'), dueAt: NOW + DAY },
      ],
    });
    const ids = s.items.map((i) => i.exerciseId);
    expect(ids).toContain('t1');
    expect(ids).toContain('mistake:g:1');
    expect(ids).not.toContain('t2');
  });
  it('honours an explicit focus and keeps pace separate from difficulty', () => {
    expect(
      buildSession({ ...base, focus: 'endgame' }).items.every((i) => i.exercise.skill === 'endgame'),
    ).toBe(true);
    expect(targetRating(1000, [], 'beginner', 'intensive')).toBe(
      targetRating(1000, [], 'beginner', 'relaxed'),
    );
  });
  it('raises and lowers the target with results', () => {
    const run = (correct: boolean) =>
      targetRating(
        1000,
        Array.from({ length: 20 }, () => att({ correct })),
        'auto',
        'balanced',
      );
    expect(run(true)).toBeGreaterThan(targetRating(1000, [], 'auto', 'balanced'));
    expect(run(false)).toBeLessThan(targetRating(1000, [], 'auto', 'balanced'));
  });
});

it('flags skills that do not transfer to games, but only with evidence', () => {
  const s = assess(weakTactics, { now: NOW }).find((x) => x.skill === 'tactics');
  const good = Array.from({ length: 20 }, () => att({}));
  expect(transferGap('tactics', good, s)).toMatchObject({ notable: true });
  expect(transferGap('tactics', good.slice(0, 5), s)).toBeNull();
});
