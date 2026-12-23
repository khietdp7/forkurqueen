import type { Game, GameAnalysis, GameMove, SavedPosition } from '@/types';
import { fenBefore } from '@/core/chess/game';
import { ANALYSIS_VERSION } from '@/core/classification/classify';
import { extractOpportunities } from '@/core/player-model/evidence';
import { exercisesFromGame } from '@/core/training/exercises';
import { db } from './db';

/** Two records of the same game share this even when headers differ slightly. */
export function fingerprint(g: {
  moves: GameMove[];
  playedAt: number;
  white: string;
  black: string;
  url?: string;
  initialFen: string;
}): string {
  if (g.url) return g.url;
  const text = `${g.initialFen.split(' ')[0]}|${g.moves.map((m) => m.uci).join('')}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  const day = new Date(g.playedAt).toISOString().slice(0, 10);
  return `${day}|${g.white.toLowerCase()}|${g.black.toLowerCase()}|${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

/** Adds games, skipping any already stored for this profile. */
export async function addGames(games: Game[]): Promise<{ added: Game[]; duplicates: number }> {
  if (!games.length) return { added: [], duplicates: 0 };
  return db.transaction('rw', db.games, async () => {
    const added: Game[] = [];
    const seen = new Set<string>();
    for (const g of games) {
      const exists =
        seen.has(g.fingerprint) ||
        (await db.games.where({ profileId: g.profileId, fingerprint: g.fingerprint }).count());
      if (exists) continue;
      seen.add(g.fingerprint);
      added.push(g);
    }
    await db.games.bulkAdd(added);
    return { added, duplicates: games.length - added.length };
  });
}

/** Stores an analysis and everything derived from it, replacing any earlier derivation. */
export async function saveAnalysis(game: Game, an: GameAnalysis): Promise<void> {
  const opps = extractOpportunities(game, an);
  const exercises = exercisesFromGame(game, an);
  const gems: SavedPosition[] = an.moves
    .filter((m) => m.classification === 'brilliant' && m.color === game.playerColor)
    .map((m) => ({
      id: `brilliant:${game.id}:${m.ply}`,
      profileId: game.profileId,
      fen: fenBefore(game, m.ply),
      label: m.san,
      kind: 'brilliant',
      gameId: game.id,
      ply: m.ply,
      createdAt: game.playedAt,
    }));
  await db.transaction(
    'rw',
    [db.games, db.analyses, db.opportunities, db.exercises, db.positions],
    async () => {
      if (!(await db.games.get(game.id))) return; // deleted while the engine was working
      await db.analyses.put(an);
      await db.opportunities.where('gameId').equals(game.id).delete();
      await db.opportunities.bulkPut(opps);
      await db.exercises.where('gameId').equals(game.id).delete();
      await db.exercises.bulkPut(exercises);
      await db.positions.filter((p) => p.gameId === game.id && p.kind === 'brilliant').delete();
      await db.positions.bulkPut(gems);
      await db.games.update(game.id, { analyzedVersion: ANALYSIS_VERSION });
    },
  );
}

export async function deleteGame(id: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.games, db.analyses, db.opportunities, db.exercises, db.reviews, db.positions],
    async () => {
      const ex = await db.exercises.where('gameId').equals(id).primaryKeys();
      await db.reviews.filter((r) => ex.includes(r.exerciseId)).delete();
      await db.exercises.where('gameId').equals(id).delete();
      await db.opportunities.where('gameId').equals(id).delete();
      await db.positions.filter((p) => p.gameId === id).delete();
      await db.analyses.delete(id);
      await db.games.delete(id);
    },
  );
}

const OWNED = [
  'games',
  'analyses',
  'opportunities',
  'exercises',
  'reviews',
  'attempts',
  'sessions',
  'repertoire',
  'positions',
] as const;

export async function deleteProfile(id: string): Promise<void> {
  await db.transaction('rw', [db.profiles, ...OWNED.map((t) => db.table(t))], async () => {
    for (const t of OWNED) await db.table(t).where('profileId').equals(id).delete();
    await db.profiles.delete(id);
  });
}
