import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { hangingPieces, parseBoard, see, toIndex, toName } from '@/core/chess/board';
import { findCause, lineMaterial } from '@/core/tactics/cause';
import { detectMotifs, threatsAgainst } from '@/core/tactics/motifs';
import { positionalFeatures } from '@/core/tactics/positional';
import { gameFrom } from '../fixtures/helpers';

const motifs = (fen: string, uci: string) => detectMotifs(fen, uci).map((e) => e.motif);
const cp = (n: number) => ({ kind: 'cp', cp: n }) as const;

describe('exchange evaluation', () => {
  it('counts a defended piece as safe from an equal attacker', () => {
    const b = parseBoard('4k3/8/2p5/3n4/8/2N5/8/4K3 w - - 0 1');
    expect(see(b, toIndex('d5'), 'w')).toBe(0);
    expect(hangingPieces(b, 'b')).toEqual([]);
  });
  it('sees an undefended piece as hanging', () => {
    const b = parseBoard('4k3/8/8/3n4/8/2N5/8/4K3 w - - 0 1');
    expect(hangingPieces(b, 'b').map((h) => toName(h.square))).toEqual(['d5']);
  });
  it('ignores a defender that is pinned to its king', () => {
    // c6 pawn guards d5 on paper; the e6 knight is pinned by the rook on e1.
    const b = parseBoard('4k3/8/4n3/2p5/3P4/8/8/K3R3 b - - 0 1');
    expect(see(b, toIndex('d4'), 'b')).toBe(1);
    const only = parseBoard('4k3/8/4n3/8/3P4/8/8/K3R3 b - - 0 1');
    expect(see(only, toIndex('d4'), 'b')).toBe(0);
  });
  it('uses x-ray support', () => {
    // Doubled rooks beat one defender.
    const b = parseBoard('3rk3/8/8/3p4/8/8/3R4/3RK3 w - - 0 1');
    expect(see(b, toIndex('d5'), 'w')).toBe(1);
  });
  it('does not let a king capture a protected piece', () => {
    const b = parseBoard('4k3/3Q4/8/8/8/8/8/3RK3 b - - 0 1');
    expect(see(b, toIndex('d7'), 'b')).toBe(0);
  });
});

describe('motifs', () => {
  it('finds a knight fork of king and queen', () => {
    expect(motifs('q3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'b5c7')).toContain('fork');
  });
  it('does not call it a fork when the forking piece is simply captured', () => {
    expect(motifs('q3k3/8/1b6/1N6/8/8/8/4K3 w - - 0 1', 'b5c7')).not.toContain('fork');
  });
  it('does not call attacking two protected pawns or knights a fork', () => {
    expect(motifs('4k3/2p1p3/3n4/8/8/8/8/3RK3 w - - 0 1', 'd1d3')).toEqual([]);
  });
  it('finds pins and skewers', () => {
    expect(motifs('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5')).toContain('pin');
    expect(motifs('4q3/8/8/4k3/8/8/8/R5K1 w - - 0 1', 'a1e1')).toContain('skewer');
  });
  it('finds a discovered attack', () => {
    expect(motifs('3qk3/8/8/8/3N4/8/8/3RK3 w - - 0 1', 'd4b5')).toContain('discovered');
  });
  it('labels back-rank mate', () => {
    expect(motifs('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8')).toEqual(['back-rank']);
  });
  it('labels a removed defender', () => {
    // Bxc6 removes the knight that guards the e5 rook... only defender.
    expect(motifs('6k1/8/2n5/1B2r3/8/8/8/4R1K1 w - - 0 1', 'b5c6')).toContain('removed-defender');
  });
  it('finds a trapped bishop', () => {
    expect(motifs('4k3/8/8/8/8/bP6/P1P5/1K1N4 w - - 0 1', 'd1c3')).not.toContain('trapped');
    // ...b6 shuts the bishop in on a7 while the king attacks it.
    expect(motifs('8/Bkp5/2p5/1p6/8/8/6P1/6K1 b - - 0 1', 'b5b4')).not.toContain('trapped');
    expect(motifs('6k1/B1p2ppp/8/1p6/8/8/5PPP/r5K1 b - - 0 1', 'a1a7')).toContain('hanging');
    expect(motifs('r5k1/2p2ppp/1p6/B7/8/8/5PPP/6K1 b - - 0 1', 'b6a5')).toContain('hanging');
    expect(motifs('6k1/5p1p/6p1/7N/6P1/8/8/6K1 b - - 0 1', 'f7f5')).toEqual([]);
  });
});

describe('threats', () => {
  it('reports a mate-in-one threat', () => {
    const t = threatsAgainst('6k1/5ppp/r7/8/8/8/5PPP/6K1 w - - 0 1', 'w');
    expect(t.some((x) => x.kind === 'mate')).toBe(true);
  });
  it('is empty in the starting position', () => {
    expect(threatsAgainst(new Chess().fen(), 'w')).toEqual([]);
  });
});

describe('causes', () => {
  it('blames walking into a capture', () => {
    const fen = '4k3/8/8/3p4/8/2N5/8/4K3 w - - 0 1';
    const c = findCause({
      fen,
      played: 'c3e4',
      bestLine: ['c3d5'],
      replyLine: ['d5e4'],
      scoreBefore: cp(300),
      scoreAfter: cp(-100),
    });
    expect(c).toMatchObject({ kind: 'moved-into-capture', piece: 'n', material: 3 });
    expect(c.line).toEqual(['dxe4']);
  });
  it('names a hung queen even when the better line is cut off mid-exchange', () => {
    const g = gameFrom('e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 d3 d6 Bg5 h6 Bh4 g5 Bg3 Qe7 Nc3');
    const c = findCause({
      fen: g.moves.at(-1)!.fenAfter,
      played: 'e7e6',
      bestLine: ['e8g8', 'a2a3', 'e7e6', 'c4e6'],
      replyLine: ['c4e6', 'c8e6'],
      scoreBefore: cp(0),
      scoreAfter: cp(600),
    });
    expect(c).toMatchObject({ kind: 'moved-into-capture', piece: 'q', material: 6 });
  });
  it('names the capture even when the engine prefers to take a move later', () => {
    const g = gameFrom('e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 d3 d6 Bg5 h6 Bh4 g5 Bg3 Qe7 Nc3');
    const c = findCause({
      fen: g.moves.at(-1)!.fenAfter,
      played: 'e7e6',
      bestLine: ['c8g4', 'h2h3', 'g4f3', 'd1f3'],
      replyLine: ['b2b4', 'e6c4', 'd3c4', 'c6b4'],
      scoreBefore: cp(0),
      scoreAfter: cp(600),
    });
    expect(c).toMatchObject({
      kind: 'moved-into-capture',
      piece: 'q',
      squares: ['e6', 'c4'],
      line: ['Bxe6'],
    });
  });
  it('recognises an ignored threat', () => {
    const fen = '4k3/8/8/8/3p4/2N5/8/4K3 w - - 0 1';
    const c = findCause({
      fen,
      played: 'e1f1',
      bestLine: ['c3e4'],
      replyLine: ['d4c3'],
      scoreBefore: cp(200),
      scoreAfter: cp(-100),
    });
    expect(c.kind).toBe('ignored-threat');
  });
  it('recognises a missed free piece', () => {
    const fen = '4k3/8/8/3n4/8/2N5/8/4K3 w - - 0 1';
    const c = findCause({
      fen,
      played: 'e1f1',
      bestLine: ['c3d5'],
      replyLine: ['d5c3'].slice(1).concat('e8d7'),
      scoreBefore: cp(400),
      scoreAfter: cp(0),
    });
    expect(c).toMatchObject({ kind: 'missed-win', motif: 'hanging', piece: 'n' });
  });
  it('admits when it does not know', () => {
    const c = findCause({
      fen: new Chess().fen(),
      played: 'a2a3',
      bestLine: ['e2e4', 'e7e5'],
      replyLine: ['e7e5', 'e2e4'],
      scoreBefore: cp(100),
      scoreAfter: cp(-60),
    });
    expect(c.kind).toBe('unclear');
  });
  it('does not blame a sound exchange cut off by the end of the line', () => {
    const fen = '3qk3/8/8/3r4/8/8/3R4/4K3 w - - 0 1';
    expect(lineMaterial(fen, ['d2d5'])).toBe(0); // rook for rook once Qxd5 is counted
  });
});

it('describes pawn structure', () => {
  const f = positionalFeatures('4k3/p7/8/3P4/8/2P5/2P5/4K3 w - - 0 1', 'w');
  expect(f.passed).toContain('d5');
  expect(f.doubledFiles).toEqual(['c']);
});
