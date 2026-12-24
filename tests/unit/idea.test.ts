import { describe, expect, it } from 'vitest';
import { ideaOf } from '@/core/tactics/idea';
import { gameFrom } from '../fixtures/helpers';

const after = (moves: string) => gameFrom(moves).moves.at(-1)!.fenAfter;
const idea = (moves: string, ...line: string[]) => ideaOf(after(moves), line);

describe('what a move does', () => {
  it('names opening ideas', () => {
    expect(idea('e4 e5', 'g1f3')).toBe('attacks the pawn on e5');
    expect(idea('e4 e5 Nf3', 'b8c6')).toBe('takes care of the pawn on e5, which was in danger');
    expect(idea('e4 e5 Nf3 Nc6 Bc4 Bc5', 'e1g1')).toContain('king away from the centre');
    expect(idea('a3 e5', 'b1c3')).toBe('brings the knight into play');
    expect(idea('a3 a6', 'd2d4')).toBe('claims space in the centre');
  });
  it('tells captures apart', () => {
    expect(idea('e4 d5 exd5', 'd8d5')).toBe('takes the pawn on d5, which was not protected well enough');
    expect(ideaOf(after('e4 d5 exd5'), ['d8d5'], 'd5')).toBe('takes back on d5');
    expect(idea('e4 e5 Nf3 Nc6 d4 d6', 'd4e5', 'd6e5')).toBe('offers an even trade on e5');
    expect(idea('e4 a6 e5 d5', 'e5d6', 'c7d6')).toBe('offers an even trade on d6');
  });
  it('sees checks, mates and mating threats', () => {
    expect(idea('e4 e5 Qh5 Nc6 Bc4 Nf6', 'h5f7')).toBe('is checkmate');
    expect(idea('e4 e5 Bc4 Nc6', 'd1h5')).toBe('threatens checkmate on the next move');
    expect(idea('e4 e5 Bc4 Nc6 Qh5', 'g7g6')).toBe('stops a mating threat');
    expect(idea('e4 f6 Qh5+', 'g7g6')).toBe('blocks the check');
  });
  it('moves a threatened piece out of danger', () => {
    expect(idea('e4 Nf6 e5', 'f6d5')).toBe('moves the knight out of danger');
  });
  it('explains a quiet move by what it prepares in the line', () => {
    const trap = after('e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 d3 d6 Bg5 h6 Bh4 g5 Bg3 Qe7 Nc3');
    expect(ideaOf(trap, ['h6h5', 'h2h3', 'h5h4'])).toBe('prepares h4, which attacks the bishop on g3');
  });
  it('stays silent rather than guess', () => {
    expect(idea('e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 d3 d6', 'h2h3')).toBeNull();
    expect(ideaOf(after('e4 e5'), [])).toBeNull();
  });
});
