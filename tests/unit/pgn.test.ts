import { describe, expect, it } from 'vitest';
import {
  buildPgn,
  parseClock,
  parseGame,
  parsePgnFile,
  parseTimeControl,
  splitPgn,
} from '@/services/importer/pgn';
import { profile } from '../fixtures/helpers';

export const PGN = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2024.03.01"]
[White "tester"]
[Black "Rival"]
[Result "1-0"]
[WhiteElo "812"]
[TimeControl "600+5"]
[Link "https://www.chess.com/game/live/123"]

1. e4 {[%clk 0:09:58.1]} 1... e5 {[%clk 0:09:57]} 2. Qh5 {[%clk 0:09:50] [a note]} 2... Nc6 3. Bc4 Nf6 4. Qxf7# 1-0
`;
const ctx = { profile: profile({ aliases: [] }), source: 'pgn' as const };

describe('PGN import', () => {
  it('reads metadata, clocks and result, and keeps the original', () => {
    const g = parseGame(PGN, ctx);
    expect(g).toMatchObject({
      playerColor: 'w',
      result: '1-0',
      whiteElo: 812,
      timeClass: 'rapid',
      plyCount: 7,
      url: 'https://www.chess.com/game/live/123',
      pgn: PGN,
    });
    expect(g.moves[0]!.clockMs).toBe(598_100);
    expect(g.moves[6]!.clockMs).toBeUndefined();
  });
  it('splits several games and reports broken ones without losing the rest', async () => {
    const bad = '[White "a"]\n[Black "b"]\n\n1. e4 e5 2. Ke4 *\n';
    expect(splitPgn(PGN + '\n' + bad + '\n' + PGN)).toHaveLength(3);
    const r = await parsePgnFile(PGN + '\n' + bad + '\r\n' + PGN, ctx);
    expect(r.games).toHaveLength(2);
    expect(r.errors).toMatchObject([{ index: 2 }]);
  });
  it('gives the same game the same fingerprint', () => {
    expect(parseGame(PGN, ctx).fingerprint).toBe(parseGame(PGN, ctx).fingerprint);
    const other = PGN.replace(/\[Link.*\n/, '');
    expect(parseGame(other, ctx).fingerprint).toBe(parseGame(other.replace('rapid', ''), ctx).fingerprint);
  });
  it('treats headers as untrusted', () => {
    const g = parseGame(
      PGN.replace('Rival', '<img src=x>\u202Eevil').replace(
        'https://www.chess.com/game/live/123',
        'javascript:alert(1)',
      ),
      ctx,
    );
    expect(g.black).toBe('<img src=x>evil');
    expect(g.url).toBeUndefined();
  });
  it('starts from a FEN and refuses variants', () => {
    const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    const g = parseGame(`[SetUp "1"]\n[FEN "${fen}"]\n\n1. e4 Kd7 *`, ctx);
    expect(g.initialFen).toBe(fen);
    expect(() => parseGame(PGN.replace('[Event', '[Variant "Atomic"]\n[Event'), ctx)).toThrow(/not standard/);
  });
  it('round-trips its own export', () => {
    const g = parseGame(PGN, ctx);
    const again = parseGame(buildPgn(g, 'Sparring'), ctx);
    expect(again.moves.map((m) => m.uci)).toEqual(g.moves.map((m) => m.uci));
    expect(again.moves[0]!.clockMs).toBe(598_000);
    expect(again.playedAt).toBe(g.playedAt);
  });
  it('parses clocks and time controls', () => {
    expect(parseClock('[%clk 1:02:03]')).toBe(3_723_000);
    expect(parseTimeControl('180+2').timeClass).toBe('blitz');
    expect(parseTimeControl('60').timeClass).toBe('bullet');
    expect(parseTimeControl('1/86400').timeClass).toBe('daily');
    expect(parseTimeControl('-').timeClass).toBe('untimed');
  });
});
