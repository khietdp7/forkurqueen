import { describe, expect, it } from 'vitest';
import { rematchOf } from '@/features/sparring/rematch';
import type { SessionConfig } from '@/features/sparring/session';

const config: SessionConfig = {
  source: 'sparring-blind',
  opponent: { name: 'A B', avatarSeed: 1, elo: 1200, band: 'x', archetype: 'attacker', seed: 7 },
  color: 'w',
  timeControl: { baseMs: 300_000, incMs: 0 },
  blind: true,
  playerName: 'Guest',
  playerElo: 1000,
  profileId: 'p',
};

describe('rematch', () => {
  it('keeps the opponent and clock, swaps colours and plays a new game', () => {
    const r = rematchOf(config, 99, 1020);
    expect(r).toMatchObject({ color: 'b', playerElo: 1020, timeControl: config.timeControl });
    expect(r.opponent).toEqual({ ...config.opponent, seed: 99 });
    expect(rematchOf(r, 1, 1).color).toBe('w');
  });
  it('is never blind or part of the diagnostic series, and keeps other kinds of game', () => {
    expect(rematchOf(config, 1, 1)).toMatchObject({ blind: false, source: 'sparring' });
    const kind = (source: SessionConfig['source']) => rematchOf({ ...config, source }, 1, 1).source;
    expect([kind('diagnostic'), kind('adaptive'), kind('guided')]).toEqual([
      'sparring',
      'adaptive',
      'guided',
    ]);
  });
});
