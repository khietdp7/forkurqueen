import { describe, expect, it } from 'vitest';
import { capturedPieces, material, parseBoard } from '@/core/chess/board';
import { START_FEN } from '@/core/chess/game';
import { gameFrom } from '../fixtures/helpers';

const taken = (moves: string) =>
  capturedPieces([START_FEN, ...gameFrom(moves).moves.map((m) => m.fenAfter)].map(parseBoard));

describe('captured pieces', () => {
  it('starts empty and lists losses by value', () => {
    expect(taken('e4 e5')).toEqual({ w: [], b: [] });
    expect(taken('e4 d5 exd5 Qxd5 Nc3 Qe5+ Be2 Qxe2+ Ngxe2')).toEqual({ w: ['b', 'p'], b: ['q', 'p'] });
  });
  it('counts en passant once', () => {
    expect(taken('e4 a6 e5 d5 exd6')).toEqual({ w: [], b: ['p'] });
  });
  it('does not call a promotion a loss, and keeps the lead right', () => {
    const line = 'a4 b5 axb5 a6 bxa6 Bb7 axb7 Nc6 bxa8=Q';
    expect(taken(line)).toEqual({ w: [], b: ['r', 'b', 'p', 'p'] });
    const end = material(parseBoard(gameFrom(line).moves.at(-1)!.fenAfter));
    expect(end.w - end.b).toBe(18);
  });
});
