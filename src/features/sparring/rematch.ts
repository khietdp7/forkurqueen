import type { SessionConfig } from './session';

/** The same opponent again with the colours swapped. */
export function rematchOf(c: SessionConfig, seed: number, playerElo: number): SessionConfig {
  return {
    ...c,
    // Blind games are over once the opponent is known, and a rematch is not a step of the diagnostic series.
    source: c.source === 'sparring-blind' || c.source === 'diagnostic' ? 'sparring' : c.source,
    blind: false,
    color: c.color === 'w' ? 'b' : 'w',
    // Same strength and style. A new seed, or the same moves would come back.
    opponent: { ...c.opponent, seed },
    playerElo,
  };
}
