import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { GameAnalysis } from '@/types';
import { ANALYSIS_VERSION } from '@/core/classification/classify';
import { createClient } from '@/services/chesscom/client';
import { exportBackup, importBackup } from '@/services/storage/backup';
import { db, evalCache } from '@/services/storage/db';
import { addGames, deleteGame, deleteProfile, saveAnalysis } from '@/services/storage/repo';
import { gameFrom, profile } from '../fixtures/helpers';

const analysis = (loss: number): GameAnalysis => ({
  gameId: 'g1',
  profileId: 'p1',
  version: 1,
  preset: 'quick',
  engine: 'x',
  createdAt: 0,
  scores: [],
  accuracy: { w: 1, b: 1 },
  phaseAccuracy: { w: {}, b: {} },
  counts: { w: {}, b: {} },
  keyPlies: [],
  turningPoint: null,
  moves: [
    {
      ply: 1,
      color: 'w',
      san: 'e4',
      uci: 'e2e4',
      phase: 'middlegame',
      classification: 'blunder',
      expectedBefore: 0.6,
      expectedAfter: 0.6 - loss,
      loss,
      accuracy: 1,
      scored: true,
      scoreBefore: { kind: 'cp', cp: 100 },
      scoreAfter: { kind: 'cp', cp: -100 },
      bestUci: 'd2d4',
      bestSan: 'd4',
      bestLine: ['d4'],
      altLines: [
        { san: ['d4'], uci: ['d2d4'], score: { kind: 'cp', cp: 100 } },
        { san: ['c4'], uci: ['c2c4'], score: { kind: 'cp', cp: 0 } },
      ],
      replyLine: [],
      replyUci: [],
      events: [],
      verified: true,
      cause: { kind: 'unclear', squares: [], line: [] },
    },
  ],
});

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.profiles.put(profile());
});

describe('games', () => {
  it('refuses duplicates within and across imports, per profile', async () => {
    const g = gameFrom('e4 e5');
    expect((await addGames([g, { ...g, id: 'g2' }])).duplicates).toBe(1);
    expect((await addGames([{ ...g, id: 'g3' }])).added).toHaveLength(0);
    expect((await addGames([{ ...g, id: 'g4', profileId: 'p2' }])).added).toHaveLength(1);
  });
  it('re-analysis replaces evidence instead of doubling it', async () => {
    const g = gameFrom('e4 e5');
    await addGames([g]);
    await saveAnalysis(g, analysis(0.3));
    const n = await db.opportunities.count();
    expect(n).toBeGreaterThan(0);
    await saveAnalysis(g, analysis(0.3));
    expect(await db.opportunities.count()).toBe(n);
    expect(await db.exercises.count()).toBe(1);
  });
  it('deletes everything derived from a game', async () => {
    const g = gameFrom('e4 e5');
    await addGames([g]);
    await saveAnalysis(g, analysis(0.3));
    await deleteGame(g.id);
    for (const t of [db.games, db.analyses, db.opportunities, db.exercises]) expect(await t.count()).toBe(0);
    await saveAnalysis(g, analysis(0.3)); // late result for a deleted game
    expect(await db.analyses.count()).toBe(0);
  });
});

describe('backup', () => {
  it('round-trips and survives being imported twice', async () => {
    const g = gameFrom('e4 e5 Nf3');
    await addGames([g]);
    await saveAnalysis(g, analysis(0.3));
    const text = await exportBackup();
    await deleteProfile('p1');
    expect(await db.games.count()).toBe(0);
    await importBackup(text);
    await importBackup(text);
    expect(await db.games.get('g1')).toEqual({ ...g, analyzedVersion: ANALYSIS_VERSION });
    expect(await db.games.count()).toBe(1);
  });
  it('rejects foreign or damaged files and leaves data alone', async () => {
    await addGames([gameFrom('e4')]);
    await expect(importBackup('nope')).rejects.toThrow(/not valid JSON/);
    await expect(importBackup('{"app":"other"}')).rejects.toThrow(/not a usable/);
    const b = JSON.parse(await exportBackup());
    b.tables.games[0].url = 'javascript:alert(1)';
    await expect(importBackup(JSON.stringify(b))).rejects.toThrow(/games/);
    b.tables.games = [];
    b.format = 99;
    await expect(importBackup(JSON.stringify(b))).rejects.toThrow(/newer version/);
    expect(await db.games.count()).toBe(1);
  });
});

it('caches evaluations by key', async () => {
  const v = { positionKey: 'x', fen: '', lines: [], depth: 1, nodes: 1, budget: { multipv: 1 }, engine: 'e' };
  await evalCache.put('k', v);
  expect(await evalCache.get('k')).toEqual(v);
  expect(await evalCache.get('other')).toBeUndefined();
});

describe('Chess.com client', () => {
  const month = {
    games: [
      {
        url: 'https://www.chess.com/game/live/1',
        pgn: '[White "Me"]\n[Black "You"]\n[Result "1-0"]\n[TimeControl "600"]\n\n1. e4 {[%clk 0:09:59]} e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0',
        rules: 'chess',
        rated: true,
        time_class: 'rapid',
        end_time: 1700000000,
        white: { username: 'Me', rating: 900 },
        black: { username: 'You', rating: 910 },
      },
      {
        url: 'https://www.chess.com/game/live/2',
        pgn: 'x',
        rules: 'bughouse',
        white: { username: 'Me' },
        black: { username: 'You' },
      },
    ],
  };
  const reply = (body: unknown, status = 200, headers = {}) =>
    new Response(status === 304 ? null : JSON.stringify(body), { status, headers });

  it('maps completed games and skips variants', async () => {
    const c = createClient(async () => reply(month));
    const r = await c.month('me', '2023/11', profile());
    expect(r.skipped).toBe(1);
    expect(r.games[0]).toMatchObject({
      playerColor: 'w',
      whiteElo: 900,
      rated: true,
      source: 'chesscom',
      timeClass: 'rapid',
      playedAt: 1_700_000_000_000,
      url: 'https://www.chess.com/game/live/1',
    });
  });
  it('runs requests one at a time', async () => {
    let live = 0;
    let max = 0;
    const c = createClient(async () => {
      max = Math.max(max, ++live);
      await new Promise((r) => setTimeout(r, 5));
      live--;
      return reply({ username: 'me' });
    });
    await Promise.all([c.player('aa'), c.player('bb'), c.player('cc')]);
    expect(max).toBe(1);
  });
  it('backs off on 429, then succeeds', async () => {
    let n = 0;
    const c = createClient(async () => (++n < 3 ? reply({}, 429) : reply({ username: 'me' })), 1);
    expect((await c.player('me')).username).toBe('me');
    expect(n).toBe(3);
  });
  it('sends no custom headers, which Chess.com refuses from browsers', async () => {
    const seen: (RequestInit | undefined)[] = [];
    const c = createClient(async (_u, i) => {
      seen.push(i);
      return reply({ username: 'me' }, 200, { etag: '"v1"' });
    });
    await c.player('me');
    await c.player('me');
    expect(seen.map((i) => i?.headers)).toEqual([undefined, undefined]);
  });
  it('explains failures plainly', async () => {
    await expect(createClient(async () => reply({}, 404)).player('zz')).rejects.toMatchObject({
      kind: 'not-found',
    });
    await expect(
      createClient(async () => Promise.reject(new TypeError('x')), 1).player('zz'),
    ).rejects.toMatchObject({ kind: 'offline' });
    await expect(createClient(async () => reply({ nope: 1 })).player('zz')).rejects.toMatchObject({
      kind: 'format',
    });
  });
});
