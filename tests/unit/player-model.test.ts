import { describe, expect, it } from 'vitest';
import { assess, rankWeaknesses, stageFor } from '@/core/player-model/assess';
import { extractOpportunities, isAssisted, sourceWeight } from '@/core/player-model/evidence';
import { countsForRating, sparringRating } from '@/core/matchmaking/rating';
import type { GameAnalysis, SkillOpportunity } from '@/types';
import { gameFrom, opp, opponent, profile } from '../fixtures/helpers';

const many = (games: number, per: number, f: (g: number, i: number) => Partial<SkillOpportunity>) =>
  Array.from({ length: games * per }, (_, k) => {
    const g = Math.floor(k / per);
    return opp({ id: `g${g}:${k}:x`, gameId: `g${g}`, ...f(g, k % per) });
  });
const tactics = (o: SkillOpportunity[], x = {}) => assess(o, x).find((s) => s.skill === 'tactics')!;

describe('confidence', () => {
  it('stays insufficient for three chances, even after perfect play', () => {
    const s = tactics(many(3, 1, () => ({})));
    expect(s.confidence).toBe('insufficient');
    expect(s.rate).toBeLessThan(0.9);
  });
  it('grows with evidence and narrows the interval', () => {
    const few = tactics(many(5, 2, (_, i) => ({ success: i === 0 })));
    const lots = tactics(many(60, 4, (_, i) => ({ success: i % 2 === 0 })));
    expect(lots.high - lots.low).toBeLessThan(few.high - few.low);
    expect(lots.confidence).toBe('high');
  });
  it('trusts 40 chances in 20 games more than 40 in 2 games', () => {
    expect(tactics(many(20, 2, () => ({}))).effectiveN).toBeGreaterThan(
      tactics(many(2, 20, () => ({}))).effectiveN,
    );
  });
  it('ignores duplicate rows', () => {
    const rows = many(6, 3, () => ({}));
    expect(tactics([...rows, ...rows]).opportunities).toBe(18);
  });
});

describe('weights and perspectives', () => {
  it('discounts assisted play', () => {
    expect(sourceWeight({ source: 'chesscom', assisted: false, rated: true })).toBe(1);
    expect(sourceWeight({ source: 'sparring', assisted: true, rated: false })).toBe(0.3);
    expect(isAssisted(gameFrom('e4', { assistance: { hints: 1, takebacks: 0, interventions: 0 } }))).toBe(
      true,
    );
  });
  it('lets old failures fade in current form but not in lifetime', () => {
    const now = Date.now();
    const rows = many(20, 3, (g) =>
      g < 10 ? { success: false, cost: 0.2, playedAt: now - 200 * 86_400_000 } : { playedAt: now },
    );
    expect(tactics(rows, { perspective: 'form', now }).rate).toBeGreaterThan(
      tactics(rows, { perspective: 'lifetime', now }).rate + 0.2,
    );
  });
  it('separates sources and time classes', () => {
    const rows = [
      ...many(4, 2, () => ({})),
      ...many(4, 2, (g, i) => ({
        id: `s${g}:${i}:x`,
        gameId: `s${g}`,
        source: 'sparring',
        timeClass: 'blitz',
      })),
    ];
    expect(tactics(rows, { perspective: 'competitive' }).games).toBe(4);
    expect(tactics(rows, { perspective: 'sparring' }).games).toBe(4);
    expect(tactics(rows, { timeClass: 'blitz' }).opportunities).toBe(8);
  });
  it('detects a trend only when it beats noise', () => {
    const now = Date.now();
    const up = many(20, 4, (g, i) => ({ success: g >= 10 || i === 0, playedAt: now + g }));
    expect(tactics(up, { now: now + 30 }).trend).toBe('up');
    expect(
      tactics(
        many(20, 4, (g, i) => ({ success: i !== 0, playedAt: now + g })),
        { now: now + 30 },
      ).trend,
    ).toBe('steady');
  });
  it('ranks weaknesses by cost, and only with enough evidence', () => {
    const rows = [
      ...many(10, 3, (_, i) => ({ success: i > 0, cost: i > 0 ? 0 : 0.3 })),
      ...many(10, 3, (g, i) => ({
        id: `e${g}:${i}`,
        gameId: `g${g}`,
        skill: 'endgame',
        success: i > 0,
        cost: i > 0 ? 0 : 0.1,
      })),
      opp({ id: 'z:1', skill: 'defense', success: false, cost: 1 }),
    ];
    expect(rankWeaknesses(assess(rows)).map((s) => s.skill)).toEqual(['tactics', 'endgame']);
  });
});

describe('opportunities', () => {
  const an = (moves: Partial<GameAnalysis['moves'][number]>[]): GameAnalysis => ({
    gameId: 'g1',
    profileId: 'p1',
    version: 1,
    preset: 'quick',
    engine: 'x',
    createdAt: 0,
    scores: [],
    accuracy: { w: 1, b: 1 },
    phaseAccuracy: { w: {}, b: {} },
    counts: { w: {}, b: {} },
    keyPlies: [],
    turningPoint: null,
    moves: moves.map((m, i) => ({
      ply: i + 1,
      color: i % 2 ? 'b' : 'w',
      san: '',
      uci: '',
      phase: 'opening',
      classification: 'good',
      expectedBefore: 0.5,
      expectedAfter: 0.5,
      loss: 0,
      accuracy: 100,
      scored: true,
      scoreBefore: { kind: 'cp', cp: 0 },
      scoreAfter: { kind: 'cp', cp: 0 },
      bestUci: null,
      bestSan: null,
      bestLine: [],
      altLines: [],
      replyLine: [],
      replyUci: [],
      events: [],
      verified: false,
      ...m,
    })) as GameAnalysis['moves'],
  });
  it('has stable ids, so re-analysis cannot inflate the sample', () => {
    const g = gameFrom('e4 e5 Nf3 Nc6');
    const ids = extractOpportunities(g, an([{}, {}, {}, {}])).map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(extractOpportunities(g, an([{}, {}, {}, {}])).map((o) => o.id)).toEqual(ids);
    expect(ids.every((i) => /^g1:[13]:/.test(i))).toBe(true); // White's moves only
  });
  it('records a hanging-piece threat as a chance to respond', () => {
    // 2...d4 hits the knight on c3, so White's third move is the opportunity.
    const g = gameFrom('e4 d5 Nc3 d4 Nce2 e5');
    const o = extractOpportunities(g, an(Array(6).fill({ phase: 'middlegame' })));
    expect(o.filter((x) => x.skill === 'threats').map((x) => x.ply)).toEqual([5]);
    expect(o.filter((x) => x.skill === 'material')).toHaveLength(3);
  });
  it('returns nothing when the player is unknown', () => {
    expect(extractOpportunities(gameFrom('e4 e5', { playerColor: null }), an([{}, {}]))).toEqual([]);
  });
});

describe('sparring rating', () => {
  const g = (i: number, x = {}) =>
    gameFrom('f3 e5 g4 Qh4#', {
      id: `g${i}`,
      playedAt: i,
      playerColor: 'b',
      opponent: opponent({ elo: 900 }),
      ...x,
    });
  it('moves with results and becomes more certain', () => {
    const p = profile({ experience: 'casual' });
    const before = sparringRating(p, []);
    const after = sparringRating(p, [g(1), g(2), g(3)]);
    expect(after.rating).toBeGreaterThan(before.rating);
    expect(after.deviation).toBeLessThan(before.deviation);
  });
  it('ignores assisted, guided and imported games', () => {
    expect(countsForRating(g(1, { assistance: { hints: 1, takebacks: 0, interventions: 0 } }))).toBe(false);
    expect(countsForRating(g(1, { source: 'guided' }))).toBe(false);
    expect(countsForRating(g(1, { source: 'chesscom', opponent: undefined }))).toBe(false);
  });
  it('starts from an imported rating without changing it', () => {
    const p = profile({ chesscomRatings: { rapid: 1444 } });
    expect(sparringRating(p, []).rating).toBe(1444);
    sparringRating(p, [g(1)]);
    expect(p.chesscomRatings).toEqual({ rapid: 1444 });
  });
});

it('names history stages', () => {
  expect(stageFor(4).name).toBe('Initial observations');
  expect(stageFor(5).name).toBe('Preliminary tendencies');
  expect(stageFor(300).name).toBe('Extensive history');
});
