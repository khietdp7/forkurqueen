/** Premoves and castling help for the board. Premove squares follow piece geometry only: the position will change. */
import { Chess, type Square } from 'chess.js';
import type { Color, PieceType } from '@/types';
import { type Board, fileOf, kingSquare, other, attackersOf, rankOf, toIndex, toName } from './board';

const HOME = { w: 4, b: 60 } as const;

/** Where the rook goes when the king moves two squares from home, or null for any other move. */
export function castleRook(board: Board, from: number, to: number): { from: number; to: number } | null {
  const p = board[from];
  if (p?.type !== 'k' || from !== HOME[p.color] || Math.abs(to - from) !== 2) return null;
  return to > from ? { from: from + 3, to: from + 1 } : { from: from - 4, to: from - 1 };
}

/** Moving the king onto its own rook means castling on that side. Returns the king's real destination. */
export function kingOntoRook(board: Board, from: number, to: number): number | null {
  const [k, r] = [board[from], board[to]];
  if (k?.type !== 'k' || r?.type !== 'r' || r.color !== k.color || from !== HOME[k.color]) return null;
  return to === from + 3 ? from + 2 : to === from - 4 ? from - 2 : null;
}

const hasRight = (fen: string, color: Color, short: boolean) => {
  const letter = short ? 'k' : 'q';
  return fen.split(' ')[2]!.includes(color === 'w' ? letter.toUpperCase() : letter);
};

/** Plain reason why this castling move is not allowed. Null when it is legal or not a castling attempt. */
export function castleProblem(board: Board, fen: string, from: number, to: number): string | null {
  const target = kingOntoRook(board, from, to) ?? to;
  const rook = castleRook(board, from, target);
  if (!rook) return null;
  const color = board[from]!.color;
  const c = new Chess(fen);
  if (c.moves({ square: toName(from) as Square, verbose: true }).some((m) => m.to === toName(target)))
    return null;
  if (!hasRight(fen, color, target > from))
    return 'You can’t castle on this side: the king or that rook has already moved.';
  const [lo, hi] = [Math.min(from, rook.from), Math.max(from, rook.from)];
  for (let s = lo + 1; s < hi; s++)
    if (board[s]) return `You can’t castle yet: the piece on ${toName(s)} is in the way.`;
  if (c.inCheck()) return 'You can’t castle while your king is in check.';
  for (const s of [rook.to, target])
    if (attackersOf(board, s, other(color)).length)
      return `You can’t castle now: ${toName(s)} is attacked, and the king may not cross or land on an attacked square.`;
  return null;
}

/** Board after the queued premoves, as if the opponent did nothing. */
export function applyPremoves(board: Board, queue: string[]): Board {
  const b = [...board];
  for (const uci of queue) {
    const [from, to] = [toIndex(uci.slice(0, 2)), toIndex(uci.slice(2, 4))];
    const p = b[from];
    if (!p) continue;
    const rook = castleRook(b, from, to);
    b[to] = uci[4] ? { ...p, type: uci[4] as PieceType } : p;
    b[from] = null;
    if (rook) {
      b[rook.to] = b[rook.from]!;
      b[rook.from] = null;
    }
  }
  return b;
}

const STEPS: Partial<Record<PieceType, [number, number][]>> = {
  n: [
    [1, 2],
    [2, 1],
    [-1, 2],
    [-2, 1],
    [1, -2],
    [2, -1],
    [-1, -2],
    [-2, -1],
  ],
  b: [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ],
  r: [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ],
};
const ALL = [...STEPS.b!, ...STEPS.r!];

/**
 * Squares a piece could reach once the opponent has moved. Blockers are ignored because they may leave,
 * and own pieces are allowed because they may be captured first (a premoved recapture).
 */
export function premoveTargets(board: Board, fen: string, from: number): number[] {
  const p = board[from];
  if (!p) return [];
  const [f, r] = [fileOf(from), rankOf(from)];
  const out: number[] = [];
  const add = (x: number, y: number) => {
    if (x >= 0 && x < 8 && y >= 0 && y < 8) out.push(y * 8 + x);
  };
  if (p.type === 'p') {
    const up = p.color === 'w' ? 1 : -1;
    for (const dx of [-1, 0, 1]) add(f + dx, r + up);
    if (r === (p.color === 'w' ? 1 : 6)) add(f, r + 2 * up);
    return out;
  }
  const reach = p.type === 'k' || p.type === 'n' ? 1 : 7;
  for (const [dx, dy] of STEPS[p.type] ?? ALL) for (let n = 1; n <= reach; n++) add(f + dx * n, r + dy * n);
  if (p.type === 'k' && from === kingSquare(board, p.color))
    for (const to of [from + 2, from - 2]) {
      const rook = castleRook(board, from, to);
      if (rook && hasRight(fen, p.color, to > from) && board[rook.from]?.type === 'r') out.push(to);
    }
  return out;
}
