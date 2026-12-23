/**
 * Chess.com Published Data API: public, read-only, completed games only.
 * Requests are strictly serial, conditional where possible, and never polled.
 * https://www.chess.com/news/view/published-data-api
 */
import { z } from 'zod';
import type { Game, PlayerProfile, TimeClass } from '@/types';
import { parseGame } from '../importer/pgn';
import { db } from '../storage/db';

const BASE = 'https://api.chess.com/pub';

export class ChesscomError extends Error {
  constructor(
    message: string,
    readonly kind: 'not-found' | 'rate-limit' | 'offline' | 'server' | 'format',
  ) {
    super(message);
  }
}

export const usernameSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{2,30}$/, 'Usernames use letters, digits, - and _ only.');

const rating = z.looseObject({ last: z.looseObject({ rating: z.number() }).optional() }).optional();
const playerSchema = z.looseObject({ username: z.string(), url: z.string().optional() });
const statsSchema = z.looseObject({
  chess_rapid: rating,
  chess_blitz: rating,
  chess_bullet: rating,
  chess_daily: rating,
});
const archivesSchema = z.object({ archives: z.array(z.string()) });
const side = z.looseObject({
  username: z.string(),
  rating: z.number().optional(),
  result: z.string().optional(),
});
const monthSchema = z.object({
  games: z.array(
    z.looseObject({
      url: z.string(),
      pgn: z.string().optional(),
      time_class: z.string().optional(),
      rated: z.boolean().optional(),
      rules: z.string().optional(),
      end_time: z.number().optional(),
      white: side,
      black: side,
    }),
  ),
});

type Fetcher = typeof fetch;
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      rej(new DOMException('Cancelled', 'AbortError'));
    });
  });

interface Cached {
  etag?: string;
  modified?: string;
  body: unknown;
}

let chain: Promise<unknown> = Promise.resolve();

export function createClient(fetcher: Fetcher = (...a) => fetch(...a), backoffMs = 1500) {
  async function request<T>(path: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
    const key = `chesscom:${path}`;
    const cached = (await db.kv.get(key))?.value as Cached | undefined;
    const headers: Record<string, string> = {};
    if (cached?.etag) headers['If-None-Match'] = cached.etag;
    else if (cached?.modified) headers['If-Modified-Since'] = cached.modified;
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetcher(BASE + path, { headers, signal, credentials: 'omit' });
      } catch {
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        if (attempt < 2) {
          await sleep(backoffMs * 2 ** attempt, signal);
          continue;
        }
        throw new ChesscomError(
          'Chess.com could not be reached. Check your connection, or import a PGN file instead.',
          'offline',
        );
      }
      let body: unknown;
      if (res.status === 304 && cached) body = cached.body;
      else if (res.status === 404 || res.status === 410)
        throw new ChesscomError('Chess.com has no public player with that username.', 'not-found');
      else if (res.status === 429 || res.status >= 500) {
        if (attempt < 3) {
          const after = Number(res.headers.get('retry-after'));
          await sleep(after > 0 ? Math.min(after, 60) * 1000 : backoffMs * 2 ** attempt, signal);
          continue;
        }
        throw new ChesscomError(
          res.status === 429
            ? 'Chess.com is limiting requests right now. Try again in a few minutes.'
            : 'Chess.com is having trouble right now. Try again later.',
          res.status === 429 ? 'rate-limit' : 'server',
        );
      } else if (!res.ok) throw new ChesscomError(`Chess.com refused the request (${res.status}).`, 'server');
      else body = await res.json().catch(() => undefined);
      const parsed = schema.safeParse(body);
      if (!parsed.success) throw new ChesscomError('Chess.com sent data in an unexpected format.', 'format');
      if (res.status !== 304)
        await db.kv.put({
          key,
          value: {
            etag: res.headers.get('etag') ?? undefined,
            modified: res.headers.get('last-modified') ?? undefined,
            body,
          } satisfies Cached,
        });
      return parsed.data;
    }
  }

  /** One request at a time across the whole app. */
  const get = <T>(path: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> => {
    const run = chain.then(() => request(path, schema, signal));
    chain = run.catch(() => {});
    return run;
  };

  return {
    player: (u: string, signal?: AbortSignal) => get(`/player/${u.toLowerCase()}`, playerSchema, signal),
    async ratings(u: string, signal?: AbortSignal): Promise<Partial<Record<TimeClass, number>>> {
      const s = await get(`/player/${u.toLowerCase()}/stats`, statsSchema, signal);
      const out: Partial<Record<TimeClass, number>> = {};
      for (const c of ['rapid', 'blitz', 'bullet', 'daily'] as const) {
        const r = s[`chess_${c}`]?.last?.rating;
        if (r) out[c] = r;
      }
      return out;
    },
    /** Months newest first, as "YYYY/MM". */
    async months(u: string, signal?: AbortSignal): Promise<string[]> {
      const a = await get(`/player/${u.toLowerCase()}/games/archives`, archivesSchema, signal);
      return a.archives.flatMap((x) => x.match(/\/(\d{4}\/\d{2})$/)?.[1] ?? []).reverse();
    },
    async month(
      u: string,
      month: string,
      profile: PlayerProfile,
      signal?: AbortSignal,
    ): Promise<{ games: Game[]; skipped: number }> {
      const m = await get(`/player/${u.toLowerCase()}/games/${month}`, monthSchema, signal);
      const games: Game[] = [];
      let skipped = 0;
      for (const g of m.games) {
        if (g.rules !== 'chess' || !g.pgn) {
          skipped++;
          continue;
        }
        try {
          const color = g.white.username.toLowerCase() === u.toLowerCase() ? 'w' : 'b';
          const extra: Partial<Game> = {
            rated: g.rated ?? false,
            whiteElo: g.white.rating,
            blackElo: g.black.rating,
          };
          if (/^https:\/\/www\.chess\.com\//.test(g.url)) extra.url = g.url;
          if (g.end_time) extra.playedAt = g.end_time * 1000;
          if (g.time_class === 'daily') extra.timeClass = 'daily';
          games.push(parseGame(g.pgn, { profile, source: 'chesscom', color }, extra));
        } catch {
          skipped++;
        }
      }
      return { games: games.reverse(), skipped };
    },
  };
}
export type ChesscomClient = ReturnType<typeof createClient>;
