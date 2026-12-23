import { z } from 'zod';
import { db } from './db';

export const BACKUP_FORMAT = 1;
const TABLES = [
  'profiles',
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
type TableName = (typeof TABLES)[number];

const id = z.string().min(1).max(300);
const color = z.enum(['w', 'b']);
const uci = z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/);
const fen = z
  .string()
  .max(120)
  .regex(/^[pnbrqkPNBRQK1-8/]+ [wb] \S+ \S+/);
const owned = z.looseObject({ profileId: id });

const schemas: Record<TableName, z.ZodType> = {
  profiles: z.looseObject({
    id,
    name: z.string().max(80),
    createdAt: z.number(),
    aliases: z.array(z.string().max(80)),
    experience: z.enum(['new', 'casual', 'club', 'strong', 'expert']),
    coachStyle: z.enum(['friendly', 'analyst', 'professor', 'advanced', 'minimal', 'roast']),
    explanation: z.enum(['beginner', 'intermediate', 'advanced']),
    goals: z.array(z.string()),
  }),
  games: owned.extend({
    id,
    fingerprint: z.string(),
    white: z.string().max(200),
    black: z.string().max(200),
    playerColor: color.nullable(),
    result: z.enum(['1-0', '0-1', '1/2-1/2', '*']),
    playedAt: z.number(),
    initialFen: fen,
    moves: z
      .array(z.looseObject({ ply: z.number().int(), san: z.string().max(12), uci, fenAfter: fen }))
      .max(1200),
    pgn: z.string().max(400_000),
    url: z.url({ protocol: /^https?$/ }).optional(),
  }),
  analyses: owned.extend({
    gameId: id,
    version: z.number(),
    moves: z.array(z.looseObject({ ply: z.number(), uci })),
    scores: z.array(z.looseObject({ kind: z.enum(['cp', 'mate']) })),
  }),
  opportunities: owned.extend({
    id,
    gameId: id,
    skill: z.string(),
    success: z.boolean(),
    cost: z.number(),
    playedAt: z.number(),
  }),
  exercises: owned.extend({
    id,
    fen,
    solution: z.array(uci).min(1),
    accepted: z.array(uci),
    rating: z.number(),
  }),
  reviews: owned.extend({ id, exerciseId: id, box: z.number().int().min(0).max(20), dueAt: z.number() }),
  attempts: owned.extend({ id, exerciseId: id, correct: z.boolean(), at: z.number() }),
  sessions: owned.extend({ id, createdAt: z.number(), items: z.array(z.looseObject({ exerciseId: id })) }),
  repertoire: owned.extend({ id, color, moves: z.array(z.string().max(12)) }),
  positions: owned.extend({ id, fen }),
};

const backupSchema = z.object({
  app: z.literal('fork-ur-queen'),
  format: z.number().int().max(BACKUP_FORMAT, 'This backup was made by a newer version of the app.'),
  exportedAt: z.string(),
  tables: z.object(
    Object.fromEntries(TABLES.map((t) => [t, z.array(schemas[t]).default([])])) as unknown as Record<
      TableName,
      z.ZodType
    >,
  ),
});

export async function exportBackup(): Promise<string> {
  const tables = Object.fromEntries(
    await Promise.all(TABLES.map(async (t) => [t, await db.table(t).toArray()] as const)),
  );
  return JSON.stringify({
    app: 'fork-ur-queen',
    format: BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    tables,
  });
}

/** Validates everything first, then merges atomically. Existing records with the same id are replaced. */
export async function importBackup(text: string): Promise<Record<TableName, number>> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  const parsed = backupSchema.safeParse(raw);
  if (!parsed.success) {
    const i = parsed.error.issues[0]!;
    throw new Error(
      `This is not a usable Fork Ur Queen backup (${i.path.slice(0, 4).join(' › ') || 'file'}: ${i.message}).`,
    );
  }
  const tables = parsed.data.tables as Record<
    TableName,
    { id?: string; profileId?: string; fingerprint?: string }[]
  >;
  const counts = {} as Record<TableName, number>;
  await db.transaction(
    'rw',
    TABLES.map((t) => db.table(t)),
    async () => {
      // The same game may exist under another id: keep the local copy and drop the incoming one with its rows.
      const skipped = new Set<string>();
      for (const g of tables.games) {
        const local = await db.games.where({ profileId: g.profileId, fingerprint: g.fingerprint }).first();
        if (local && local.id !== g.id) skipped.add(g.id!);
      }
      for (const t of TABLES) {
        const rows = tables[t].filter((r) => {
          const gameId = t === 'games' ? r.id : (r as { gameId?: string }).gameId;
          return !gameId || !skipped.has(gameId);
        });
        await db.table(t).bulkPut(rows);
        counts[t] = rows.length;
      }
    },
  );
  return counts;
}
