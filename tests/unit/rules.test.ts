import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { gameEnd, lineToSan, numberLine, phaseOf, playUci, START_FEN, validateFen } from '@/core/chess/game';

const play = (s: string, fen = START_FEN) => {
  const c = new Chess(fen);
  s.split(' ').forEach((m) => c.move(m));
  return c;
};

describe('chess rules', () => {
  it('rejects illegal moves without changing the position', () => {
    const c = new Chess();
    expect(playUci(c, 'e2e5')).toBeNull();
    expect(playUci(c, 'e7e5')).toBeNull();
    expect(c.fen()).toBe(START_FEN);
  });
  it('castles both ways, but not through check', () => {
    const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    expect(playUci(new Chess(fen), 'e1g1')?.san).toBe('O-O');
    expect(playUci(new Chess(fen), 'e1c1')?.san).toBe('O-O-O');
    expect(playUci(new Chess('4k3/8/8/8/8/5r2/8/4K2R w K - 0 1'), 'e1g1')).toBeNull();
  });
  it('captures en passant only at once', () => {
    const c = play('e4 a6 e5 d5');
    expect(playUci(c, 'e5d6')?.isEnPassant()).toBe(true);
    const late = play('e4 a6 e5 d5 a3 a5');
    expect(playUci(late, 'e5d6')).toBeNull();
  });
  it('promotes and underpromotes', () => {
    const fen = '8/P6k/8/8/8/8/8/K7 w - - 0 1';
    expect(playUci(new Chess(fen), 'a7a8q')?.san).toBe('a8=Q');
    expect(playUci(new Chess(fen), 'a7a8n')?.san).toBe('a8=N');
    expect(playUci(new Chess(fen), 'a7a8')).toBeNull();
  });
  it.each([
    ['checkmate', play('f3 e5 g4 Qh4#'), '0-1'],
    ['stalemate', new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), '1/2-1/2'],
    ['insufficient material', new Chess('8/8/4k3/8/8/3KB3/8/8 w - - 0 1'), '1/2-1/2'],
    ['repetition', play('Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8'), '1/2-1/2'],
    ['fifty-move rule', new Chess('8/8/4k3/8/8/3KR3/8/8 w - - 100 90'), '1/2-1/2'],
  ])('ends the game by %s', (reason, c, result) => {
    expect(gameEnd(c)).toEqual({ result, reason });
  });
  it('does not end on plain check', () => {
    const c = play('e4 e5 Bc4 Nc6 Bxf7+');
    expect(c.inCheck()).toBe(true);
    expect(gameEnd(c)).toBeNull();
  });
  it('validates FEN beyond syntax', () => {
    expect(validateFen(START_FEN)).toBeNull();
    expect(validateFen('hello')).toBeTruthy();
    expect(validateFen('4k3/8/8/8/8/8/8/8 w - - 0 1')).toBeTruthy();
    expect(validateFen('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1')).toMatch(/in check/);
  });
  it('formats lines', () => {
    expect(lineToSan(START_FEN, ['e2e4', 'e7e5', 'e2e4'])).toEqual(['e4', 'e5']);
    expect(numberLine(START_FEN, ['e4', 'e5', 'Nf3'])).toBe('1. e4 e5 2. Nf3');
    expect(numberLine(play('e4').fen(), ['e5', 'Nf3'])).toBe('1... e5 2. Nf3');
  });
  it('splits phases by material', () => {
    expect(phaseOf(START_FEN, 1)).toBe('opening');
    expect(phaseOf('8/5k2/8/3r4/8/4R3/5K2/8 w - - 0 60', 119)).toBe('endgame');
  });
});
