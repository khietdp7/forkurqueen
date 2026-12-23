import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { playUci } from '@/core/chess/game';
import { describePurpose, purposeOf } from '@/core/tactics/purpose';

const kind = (fen: string, best: string, played: string, bestLine = [best], replyLine: string[] = []) => {
  const c = new Chess(fen);
  expect(playUci(c, played)).not.toBeNull();
  return purposeOf({ fen, fenAfter: c.fen(), bestLine, replyLine })?.kind ?? null;
};
const ITALIAN = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';

describe('what a better move does', () => {
  it('recognises castling, development and central pawn moves', () => {
    expect(kind(ITALIAN, 'e1g1', 'a2a3')).toBe('castle');
    expect(kind(ITALIAN, 'b1c3', 'a2a3')).toBe('develop');
    expect(kind('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4', 'a2a3')).toBe('centre');
  });
  it('puts material in the line above anything positional', () => {
    const fen = 'r1bqkb1r/pppp1ppp/2n5/4p3/4n3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 1';
    expect(kind(fen, 'c3e4', 'a2a3', ['c3e4', 'd7d6'])).toBe('wins-material');
  });
  it('knows open files, active kings and passed pawns', () => {
    expect(kind('r4rk1/pp3ppp/2p5/8/8/2P5/PP3PPP/R4RK1 w - - 0 1', 'f1e1', 'h2h3')).toBe('open-file');
    expect(kind('8/pp3ppp/4k3/8/8/8/PP3PPP/6K1 w - - 0 1', 'g1f1', 'h2h3')).toBe('king-activity');
    expect(kind('8/5ppk/8/1P6/8/8/5PPK/8 w - - 0 1', 'b5b6', 'h2h3')).toBe('passed-pawn');
  });
  it('stays silent when nothing on the board explains the move', () => {
    expect(kind('r4rk1/pp3ppp/2p5/8/8/2P5/PP3PPP/R4RK1 w - - 0 1', 'a2a3', 'h2h3')).toBeNull();
  });
  it('speaks about the right player', () => {
    expect(
      describePurpose({ kind: 'castle', piece: 'k' }, 'O-O', { your: 'their', opponent: 'you' }).what,
    ).toMatch(/^Their king/);
  });
});
