import { describe, expect, it } from 'vitest';
import { START_FEN } from '@/core/chess/game';
import { checkup, firstDeparture, resultsAt, scoreOf } from '@/core/openings/personal';
import { RELATED } from '@/core/training/plan';
import type { RepertoireLine } from '@/types';
import { gameFrom, opp } from '../fixtures/helpers';

const italian = gameFrom('e4 e5 Nf3 Nc6 Bc4 Bc5', {
  id: 'a',
  result: '1-0',
  opening: { eco: 'C50', name: 'Italian Game: Giuoco Piano', ply: 6 },
});
const transposed = gameFrom('Nf3 Nc6 e4 e5 d4 exd4', {
  id: 'b',
  result: '0-1',
  opening: { eco: 'C44', name: 'Scotch Game', ply: 6 },
});
const line = (moves: string, color: 'w' | 'b' = 'w'): RepertoireLine => ({
  id: moves,
  profileId: 'p1',
  color,
  name: 'Test',
  eco: 'C50',
  moves: moves.split(' '),
  createdAt: 0,
  box: 0,
  dueAt: 0,
});

describe('own results in the explorer', () => {
  it('finds a position through transposition and counts each reply', () => {
    const r = resultsAt([italian, transposed], italian.moves[3]!.fenAfter);
    expect(r.total).toEqual({ games: 2, wins: 1, draws: 0, losses: 1 });
    expect(r.next.get('Bc4')?.wins).toBe(1);
    expect(r.next.get('d4')?.losses).toBe(1);
    expect(scoreOf(r.total)).toBe(0.5);
  });
  it('ignores scenario games and games without a known player', () => {
    const games = [
      gameFrom('e4 e5 Nf3 Nc6', { id: 's', source: 'scenario', result: '1-0' }),
      gameFrom('e4 e5 Nf3 Nc6', { id: 'n', playerColor: null, result: '1-0' }),
    ];
    expect(resultsAt(games, START_FEN).total.games).toBe(0);
  });
});

describe('opening doctor', () => {
  it('groups by family and names the repeated slip by total cost', () => {
    const again = { ...italian, id: 'c', result: '0-1' as const };
    const slips = [
      opp({ id: 'a:5:opening', ply: 5, skill: 'opening', success: false, cost: 0.1 }),
      opp({ id: 'c:5:opening', ply: 5, skill: 'opening', success: false, cost: 0.1 }),
      opp({ id: 'c:3:opening', ply: 3, skill: 'opening', success: false, cost: 0.15 }),
    ];
    const [first] = checkup([italian, again, transposed], slips);
    expect(first).toMatchObject({
      family: 'Italian Game',
      color: 'w',
      tally: { games: 2, wins: 1, losses: 1 },
    });
    expect(first!.problem).toMatchObject({ san: 'Bc4', times: 2 });
    expect(first!.problem!.cost).toBeCloseTo(0.2);
  });
});

describe('leaving the repertoire', () => {
  it('says who left first and what was expected', () => {
    expect(firstDeparture(italian, [line('e4 e5 Nf3 Nc6 Bb5')])).toMatchObject({
      ply: 4,
      by: 'you',
      expected: 'Bb5',
      played: 'Bc4',
    });
    expect(firstDeparture(italian, [line('e4 e5 Nf3 Nc6 Bc4 Nf6')])).toMatchObject({
      ply: 5,
      by: 'opponent',
      expected: 'Nf6',
    });
    expect(firstDeparture(italian, [line('e4 e5 Nf3')])).toMatchObject({ by: 'end' });
    expect(firstDeparture(italian, [line('d4 d5')])).toBeNull();
    expect(firstDeparture(italian, [line('e4 e5', 'b')])).toBeNull();
  });
});

it('never lists a skill as related to itself', () => {
  for (const [skill, related] of Object.entries(RELATED)) expect(related).not.toContain(skill);
});
