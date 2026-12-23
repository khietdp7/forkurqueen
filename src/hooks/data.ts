import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { useApp } from '@/app/store';
import { sparringRating } from '@/core/matchmaking/rating';
import { db } from '@/services/storage/db';
import type { Game, PlayerProfile } from '@/types';

export function useProfile(): PlayerProfile | undefined {
  const id = useApp((s) => s.profileId);
  return useLiveQuery(() => (id ? db.profiles.get(id) : undefined), [id]);
}

const all = <T>(
  table:
    | 'games'
    | 'analyses'
    | 'opportunities'
    | 'exercises'
    | 'reviews'
    | 'attempts'
    | 'sessions'
    | 'repertoire'
    | 'positions',
  id: string | null,
) =>
  id ? (db.table(table).where('profileId').equals(id).toArray() as Promise<T[]>) : Promise.resolve([] as T[]);

export function useOwned<T>(table: Parameters<typeof all>[0]): T[] | undefined {
  const id = useApp((s) => s.profileId);
  return useLiveQuery(() => all<T>(table, id), [table, id]);
}

/** Newest first. */
export function useGames(): Game[] | undefined {
  const games = useOwned<Game>('games');
  return useMemo(() => games && [...games].sort((a, b) => b.playedAt - a.playedAt), [games]);
}

export function useRating() {
  const profile = useProfile();
  const games = useGames();
  return useMemo(() => (profile && games ? sparringRating(profile, games) : null), [profile, games]);
}
