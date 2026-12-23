import { generateOpponent } from '@/core/matchmaking/match';
import { turnOf } from '@/core/chess/board';
import type { ArchetypeId, Color, PlayerProfile } from '@/types';
import { randomSeed } from '@/utils/rng';
import { useSession } from './session';

/** Starts an untimed game from any position. Used by endgames, scenarios and "play from here". */
export async function startPosition(o: {
  id: string;
  title: string;
  fen: string;
  color?: Color;
  goal: 'win' | 'draw';
  elo: number;
  archetype?: ArchetypeId;
  profile: PlayerProfile;
  playerElo: number;
}): Promise<void> {
  await useSession.getState().start({
    source: 'scenario',
    opponent: generateOpponent({
      rating: o.playerElo,
      targetElo: o.elo,
      seed: randomSeed(),
      archetype: o.archetype ?? 'balanced',
    }),
    color: o.color ?? turnOf(o.fen),
    timeControl: { baseMs: null, incMs: 0 },
    blind: false,
    scenario: { id: o.id, fen: o.fen, title: o.title, goal: o.goal },
    playerName: o.profile.name,
    playerElo: o.playerElo,
    profileId: o.profile.id,
  });
}
