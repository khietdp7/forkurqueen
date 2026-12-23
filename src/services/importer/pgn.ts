import { Chess } from 'chess.js';
import type { Color, Game, GameSource, PlayerProfile, TimeClass, TimeControl } from '@/types';
import { gameEnd, START_FEN, toGameMoves } from '@/core/chess/game';
import { newId } from '@/utils/rng';
import { fingerprint } from '../storage/repo';

/** Splits a multi-game file. Brackets inside comments (clock tags) do not start a new game. */
export function splitPgn(text: string): string[] {
  const games: string[] = [];
  let current: string[] = [];
  let sawMoves = false;
  let inComment = false;
  for (const line of text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')) {
    const header = !inComment && /^\s*\[\w+\s+"/.test(line);
    if (header && sawMoves) {
      games.push(current.join('\n').trim());
      current = [];
      sawMoves = false;
    }
    if (!header && line.trim()) sawMoves = true;
    if (!header)
      for (const ch of line) {
        if (ch === '{') inComment = true;
        else if (ch === '}') inComment = false;
      }
    current.push(line);
  }
  if (current.join('').trim()) games.push(current.join('\n').trim());
  return games;
}

const clean = (s: string | undefined, max = 80) =>
  (s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim()
    .slice(0, max);

export function parseClock(comment: string | undefined): number | undefined {
  const m = comment?.match(/\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/);
  return m ? Math.round((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000) : undefined;
}

export function parseTimeControl(tc: string | undefined): { control: TimeControl; timeClass: TimeClass } {
  const none = { control: { baseMs: null, incMs: 0 }, timeClass: 'untimed' as const };
  if (!tc || tc === '-' || tc === '?') return none;
  if (tc.startsWith('1/')) return { control: { baseMs: null, incMs: 0 }, timeClass: 'daily' };
  const m = tc.match(/^(?:\d+\/)?(\d+)(?:\+(\d+))?/);
  if (!m) return none;
  const base = Number(m[1]);
  const inc = Number(m[2] ?? 0);
  return { control: { baseMs: base * 1000, incMs: inc * 1000 }, timeClass: classOf(base * 1000, inc * 1000) };
}

export function classOf(baseMs: number | null, incMs: number): TimeClass {
  if (baseMs === null) return 'untimed';
  const t = baseMs / 1000 + (40 * incMs) / 1000;
  return t < 180 ? 'bullet' : t < 600 ? 'blitz' : t < 3600 ? 'rapid' : 'classical';
}

function playedAt(h: Record<string, string>): number {
  const d = (h.UTCDate ?? h.Date ?? '').replace(/\./g, '-');
  const t = h.UTCTime ?? '00:00:00';
  const v = Date.parse(`${d}T${t}Z`);
  return Number.isFinite(v) ? v : 0;
}

export interface ParseContext {
  profile: Pick<PlayerProfile, 'id' | 'name' | 'chesscomUsername' | 'aliases'>;
  source: GameSource;
  /** Forces the player's side when the names do not match. */
  color?: Color;
}

export function detectColor(white: string, black: string, p: ParseContext['profile']): Color | null {
  const mine = [p.name, p.chesscomUsername ?? '', ...p.aliases].map((s) => s.toLowerCase()).filter(Boolean);
  const [w, b] = [mine.includes(white.toLowerCase()), mine.includes(black.toLowerCase())];
  return w === b ? null : w ? 'w' : 'b';
}

/** One PGN → Game. Throws a readable error when it cannot be replayed legally. */
export function parseGame(pgn: string, ctx: ParseContext, extra: Partial<Game> = {}): Game {
  if (pgn.length > 400_000) throw new Error('This game record is too large.');
  const c = new Chess();
  try {
    c.loadPgn(pgn, { strict: false });
  } catch (e) {
    throw new Error(
      `Could not replay the moves: ${e instanceof Error ? e.message.slice(0, 120) : 'invalid PGN'}`,
      { cause: e },
    );
  }
  const h = c.getHeaders();
  if (h.Variant && !/^(standard|from position)$/i.test(h.Variant))
    throw new Error(`${clean(h.Variant, 30)} is not standard chess.`);
  const comments = new Map(c.getComments().map((x) => [x.fen, x.comment]));
  const verbose = c.history({ verbose: true });
  if (!verbose.length) throw new Error('No moves found.');
  if (verbose.length > 1200) throw new Error('This game has too many moves.');
  const moves = toGameMoves(
    c,
    verbose.map((m) => parseClock(comments.get(m.after))),
  );
  const initialFen = verbose[0]!.before ?? START_FEN;
  const white = clean(h.White) || 'White';
  const black = clean(h.Black) || 'Black';
  const { control, timeClass } = parseTimeControl(h.TimeControl);
  const end = gameEnd(c);
  const headerResult = ['1-0', '0-1', '1/2-1/2'].includes(h.Result ?? '')
    ? (h.Result as Game['result'])
    : '*';
  const elo = (v?: string) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 && n < 4000 ? n : undefined;
  };
  const link = h.Link ?? h.Site;
  const url =
    link && /^https:\/\/(www\.)?(chess\.com|lichess\.org)\/[\w/?=.-]+$/i.test(link) ? link : undefined;
  const at = playedAt(h);
  const g: Game = {
    id: newId(),
    profileId: ctx.profile.id,
    source: ctx.source,
    fingerprint: '',
    white,
    black,
    whiteElo: elo(h.WhiteElo),
    blackElo: elo(h.BlackElo),
    playerColor: ctx.color ?? detectColor(white, black, ctx.profile),
    result: headerResult === '*' && end ? end.result : headerResult,
    termination: clean(h.Termination, 120) || end?.reason || '',
    playedAt: at,
    timeClass,
    timeControl: control,
    rated: /rated/i.test(h.Event ?? '') && !/unrated|casual/i.test(h.Event ?? ''),
    initialFen,
    moves,
    plyCount: moves.length,
    url,
    pgn,
    ...extra,
  };
  g.fingerprint = fingerprint(g);
  return g;
}

export interface ImportResult {
  games: Game[];
  errors: { index: number; message: string }[];
}

/** Parses in small batches so a large file never blocks the interface. */
export async function parsePgnFile(
  text: string,
  ctx: ParseContext,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<ImportResult> {
  const parts = splitPgn(text);
  const out: ImportResult = { games: [], errors: [] };
  for (let i = 0; i < parts.length; i++) {
    if (signal?.aborted) break;
    try {
      out.games.push(parseGame(parts[i]!, ctx));
    } catch (e) {
      out.errors.push({ index: i + 1, message: e instanceof Error ? e.message : 'Unreadable game.' });
    }
    if (i % 5 === 4) {
      onProgress?.(i + 1, parts.length);
      await new Promise((r) => setTimeout(r));
    }
  }
  return out;
}

/** PGN for games played here. */
export function buildPgn(
  g: Pick<
    Game,
    | 'white'
    | 'black'
    | 'whiteElo'
    | 'blackElo'
    | 'result'
    | 'playedAt'
    | 'timeControl'
    | 'initialFen'
    | 'moves'
    | 'termination'
  >,
  event: string,
): string {
  const c = new Chess(g.initialFen);
  const d = new Date(g.playedAt);
  const iso = d.toISOString();
  c.setHeader('Event', event);
  c.setHeader('Site', 'Fork Ur Queen');
  c.setHeader('Date', iso.slice(0, 10).replace(/-/g, '.'));
  c.setHeader('UTCDate', iso.slice(0, 10).replace(/-/g, '.'));
  c.setHeader('UTCTime', iso.slice(11, 19));
  c.setHeader('White', g.white);
  c.setHeader('Black', g.black);
  c.setHeader('Result', g.result);
  if (g.whiteElo) c.setHeader('WhiteElo', String(g.whiteElo));
  if (g.blackElo) c.setHeader('BlackElo', String(g.blackElo));
  c.setHeader(
    'TimeControl',
    g.timeControl.baseMs === null ? '-' : `${g.timeControl.baseMs / 1000}+${g.timeControl.incMs / 1000}`,
  );
  c.setHeader('Termination', g.termination);
  for (const m of g.moves) {
    c.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] });
    if (m.clockMs !== undefined) {
      const s = m.clockMs / 1000;
      const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');
      c.setComment(`[%clk ${Math.floor(s / 3600)}:${pad((s % 3600) / 60)}:${pad(s % 60)}]`);
    }
  }
  return c.pgn();
}
