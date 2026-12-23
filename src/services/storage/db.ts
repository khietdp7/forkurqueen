import Dexie, { type EntityTable, type Table } from 'dexie';
import type {
  Attempt,
  EngineEvaluation,
  Exercise,
  Game,
  GameAnalysis,
  PlayerProfile,
  RepertoireLine,
  ReviewState,
  SavedPosition,
  SkillOpportunity,
  TrainingSession,
} from '@/types';

export interface CachedEval {
  key: string;
  at: number;
  value: EngineEvaluation;
}
export interface KeyValue {
  key: string;
  value: unknown;
}

export class ForkDb extends Dexie {
  profiles!: EntityTable<PlayerProfile, 'id'>;
  games!: EntityTable<Game, 'id'>;
  analyses!: EntityTable<GameAnalysis, 'gameId'>;
  opportunities!: EntityTable<SkillOpportunity, 'id'>;
  exercises!: EntityTable<Exercise, 'id'>;
  reviews!: EntityTable<ReviewState, 'id'>;
  attempts!: EntityTable<Attempt, 'id'>;
  sessions!: EntityTable<TrainingSession, 'id'>;
  repertoire!: EntityTable<RepertoireLine, 'id'>;
  positions!: EntityTable<SavedPosition, 'id'>;
  evals!: Table<CachedEval, string>;
  kv!: Table<KeyValue, string>;

  constructor(name = 'fork-ur-queen') {
    super(name);
    // Add a new version() with upgrade() for every schema change; never edit a shipped one.
    this.version(1).stores({
      profiles: 'id, createdAt',
      games: 'id, profileId, [profileId+playedAt], &[profileId+fingerprint]',
      analyses: 'gameId, profileId',
      opportunities: 'id, profileId, gameId, [profileId+skill]',
      exercises: 'id, profileId, gameId',
      reviews: 'id, profileId, dueAt',
      attempts: 'id, profileId, [profileId+at], exerciseId',
      sessions: 'id, profileId, createdAt',
      repertoire: 'id, profileId',
      positions: 'id, profileId',
      evals: 'key, at',
      kv: 'key',
    });
  }
}

export const db = new ForkDb();

export const EVAL_CACHE_LIMIT = 20_000;
let puts = 0;

export const evalCache = {
  async get(key: string) {
    return (await db.evals.get(key))?.value;
  },
  async put(key: string, value: EngineEvaluation) {
    await db.evals.put({ key, at: Date.now(), value });
    if (++puts % 500 === 0) {
      const extra = (await db.evals.count()) - EVAL_CACHE_LIMIT;
      if (extra > 0) await db.evals.orderBy('at').limit(extra).delete();
    }
  },
};
