import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { parseBoard, toIndex, toName } from '@/core/chess/board';
import { applyPremoves, castleProblem, kingOntoRook, premoveTargets } from '@/core/chess/premove';

const FREE = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';
const targets = (fen: string, sq: string) =>
  premoveTargets(parseBoard(fen), fen, toIndex(sq)).map(toName).sort();
const problem = (fen: string, from: string, to: string) =>
  castleProblem(parseBoard(fen), fen, toIndex(from), toIndex(to));

describe('castling by king onto rook', () => {
  it('maps each rook to the square the king really goes to', () => {
    const b = parseBoard(FREE);
    const to = (a: string, z: string) => {
      const r = kingOntoRook(b, toIndex(a), toIndex(z));
      return r === null ? null : toName(r);
    };
    expect([to('e1', 'h1'), to('e1', 'a1'), to('e8', 'h8'), to('e8', 'a8')]).toEqual([
      'g1',
      'c1',
      'g8',
      'c8',
    ]);
    expect(to('e1', 'h8')).toBeNull();
    expect(to('a1', 'h1')).toBeNull();
  });
  it('gives the real reason when castling is not allowed', () => {
    expect(problem(FREE, 'e1', 'g1')).toBeNull();
    expect(problem(FREE, 'e1', 'h1')).toBeNull();
    expect(problem(FREE.replace('KQkq', 'Qkq'), 'e1', 'g1')).toContain('already moved');
    expect(problem('4k3/8/8/8/8/8/8/4KB1R w K - 0 1', 'e1', 'g1')).toContain('f1 is in the way');
    expect(problem('4k3/8/8/8/4r3/8/8/4K2R w K - 0 1', 'e1', 'h1')).toContain('in check');
    expect(problem('4k3/8/8/8/5r2/8/8/4K2R w K - 0 1', 'e1', 'g1')).toContain('f1 is attacked');
    expect(problem('4k3/8/8/8/6r1/8/8/4K2R w K - 0 1', 'e1', 'g1')).toContain('g1 is attacked');
    // Only the king's own path matters: an attack on b1 does not stop queenside castling.
    expect(problem('4k3/8/8/8/1r6/8/8/R3K3 w Q - 0 1', 'e1', 'c1')).toBeNull();
    expect(problem(FREE, 'e1', 'e2')).toBeNull();
  });
});

describe('premove squares', () => {
  const start = new Chess().fen();
  it('follow the piece, not today’s blockers', () => {
    expect(targets(start, 'g1')).toEqual(['e2', 'f3', 'h3']);
    expect(targets(start, 'e2')).toEqual(['d3', 'e3', 'e4', 'f3']);
    expect(targets(start, 'a1')).toHaveLength(14);
    expect(targets(start, 'e4')).toEqual([]);
  });
  it('allow castling only while the right exists', () => {
    expect(targets(FREE, 'e1')).toEqual(expect.arrayContaining(['g1', 'c1']));
    const none = targets(FREE.replace('KQkq', 'kq'), 'e1');
    expect(none).not.toContain('g1');
    expect(none).not.toContain('c1');
  });
  it('chain on the board they lead to, moving the rook when castling', () => {
    const b = applyPremoves(parseBoard(FREE), ['e1g1', 'f1e1']);
    expect([b[toIndex('g1')]?.type, b[toIndex('e1')]?.type, b[toIndex('h1')]]).toEqual(['k', 'r', null]);
  });
  it('show the promoted piece', () => {
    const b = applyPremoves(parseBoard('8/P6k/8/8/8/8/8/K7 b - - 0 1'), ['a7a8n']);
    expect(b[toIndex('a8')]).toMatchObject({ type: 'n', color: 'w' });
  });
});
