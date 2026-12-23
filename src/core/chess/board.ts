/**
 * Lightweight board geometry used by the tactical layer.
 * Squares are 0..63 with a1 = 0, h8 = 63. chess.js remains the rules authority;
 * this module only answers "who attacks what" questions, quickly and purely.
 */
import type { Color, PieceType } from '@/types';

export interface Piece {
  type: PieceType;
  color: Color;
}
export type Board = (Piece | null)[];

export const PIECE_VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const PIECE_NAME: Record<PieceType, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
export const fileOf = (s: number) => s & 7;
export const rankOf = (s: number) => s >> 3;
export const toName = (s: number) => 'abcdefgh'[fileOf(s)]! + (rankOf(s) + 1);
export const toIndex = (n: string) => n.charCodeAt(0) - 97 + (Number(n[1]) - 1) * 8;

export function parseBoard(fen: string): Board {
  const board: Board = new Array<Piece | null>(64).fill(null);
  const rows = fen.split(' ')[0]!.split('/');
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') f += Number(ch);
      else {
        board[(7 - r) * 8 + f] = {
          type: ch.toLowerCase() as PieceType,
          color: ch === ch.toLowerCase() ? 'b' : 'w',
        };
        f++;
      }
    }
  });
  return board;
}

export const turnOf = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'b' : 'w');

const DIAG = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;
const ORTHO = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
const KNIGHT = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
] as const;
const ALL = [...DIAG, ...ORTHO];

const step = (s: number, df: number, dr: number): number => {
  const f = fileOf(s) + df;
  const r = rankOf(s) + dr;
  return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : r * 8 + f;
};

export const rayDirs = (t: PieceType): readonly (readonly [number, number])[] =>
  t === 'b' ? DIAG : t === 'r' ? ORTHO : t === 'q' ? ALL : [];

/** Squares attacked by the piece on `from` (own pieces included: that is "defends"). */
export function attacksFrom(board: Board, from: number): number[] {
  const p = board[from];
  if (!p) return [];
  const out: number[] = [];
  const push = (s: number) => {
    if (s >= 0) out.push(s);
  };
  if (p.type === 'p') {
    const d = p.color === 'w' ? 1 : -1;
    push(step(from, 1, d));
    push(step(from, -1, d));
  } else if (p.type === 'n') KNIGHT.forEach(([f, r]) => push(step(from, f, r)));
  else if (p.type === 'k') ALL.forEach(([f, r]) => push(step(from, f, r)));
  else
    for (const [f, r] of rayDirs(p.type)) {
      let s = step(from, f, r);
      while (s >= 0) {
        out.push(s);
        if (board[s]) break;
        s = step(s, f, r);
      }
    }
  return out;
}

/** Squares of `color` pieces attacking `target` (pins ignored). */
export function attackersOf(board: Board, target: number, color: Color): number[] {
  const out: number[] = [];
  for (let s = 0; s < 64; s++) {
    if (board[s]?.color === color && attacksFrom(board, s).includes(target)) out.push(s);
  }
  return out;
}

export function kingSquare(board: Board, color: Color): number {
  return board.findIndex((p) => p?.type === 'k' && p.color === color);
}

export function inCheck(board: Board, color: Color): boolean {
  const k = kingSquare(board, color);
  return k >= 0 && attackersOf(board, k, other(color)).length > 0;
}

/** Board after moving from→to with no legality check (promotion defaults to queen). */
export function applyRaw(board: Board, from: number, to: number, promo?: PieceType): Board {
  const next = board.slice();
  const p = next[from]!;
  next[from] = null;
  const promotes = p.type === 'p' && (rankOf(to) === 0 || rankOf(to) === 7);
  next[to] = promotes ? { type: promo ?? 'q', color: p.color } : p;
  return next;
}

/** Attackers of `target` that may actually capture there, i.e. without exposing their own king. */
export function legalAttackers(board: Board, target: number, color: Color): number[] {
  return attackersOf(board, target, color).filter((s) => !inCheck(applyRaw(board, s, target), color));
}

/**
 * Static exchange evaluation: material (pawns) `side` nets by starting captures on `target`.
 * Each capture is played out on a copy, so x-rays, pinned defenders and
 * illegal king recaptures are handled naturally. Never negative: capturing is optional.
 */
export function see(board: Board, target: number, side: Color): number {
  const victim = board[target];
  if (!victim || victim.color === side) return 0;
  const attackers = legalAttackers(board, target, side);
  if (!attackers.length) return 0;
  attackers.sort((a, b) => PIECE_VALUE[board[a]!.type] - PIECE_VALUE[board[b]!.type]);
  const from = attackers[0]!;
  const next = applyRaw(board, from, target);
  const promoGain = board[from]!.type === 'p' && next[target]!.type === 'q' ? 8 : 0;
  return Math.max(0, PIECE_VALUE[victim.type] + promoGain - see(next, target, other(side)));
}

/** Net material of one specific capture (may be negative: a sacrifice or a bad trade). */
export function seeCapture(board: Board, from: number, to: number): number {
  const mover = board[from]!;
  const victim = board[to];
  const next = applyRaw(board, from, to);
  return (victim ? PIECE_VALUE[victim.type] : 0) - see(next, to, other(mover.color));
}

export interface HangingPiece {
  square: number;
  piece: Piece;
  /** Pawns the opponent nets. */
  gain: number;
  defended: boolean;
}

/** Pieces of `color` the opponent can win by exchange. Attacked-but-defended pieces are excluded. */
export function hangingPieces(board: Board, color: Color): HangingPiece[] {
  const out: HangingPiece[] = [];
  for (let s = 0; s < 64; s++) {
    const p = board[s];
    if (!p || p.color !== color || p.type === 'k') continue;
    const gain = see(board, s, other(color));
    if (gain > 0) out.push({ square: s, piece: p, gain, defended: attackersOf(board, s, color).length > 0 });
  }
  return out.sort((a, b) => b.gain - a.gain);
}

export function material(board: Board): Record<Color, number> {
  const m = { w: 0, b: 0 };
  for (const p of board) if (p && p.type !== 'k') m[p.color] += PIECE_VALUE[p.type];
  return m;
}

/** Pieces taken so far, keyed by the colour that lost them, most valuable first. Boards run from first to last. */
export function capturedPieces(boards: Board[]): Record<Color, PieceType[]> {
  const lost: Record<Color, PieceType[]> = { w: [], b: [] };
  const count = (b: Board, c: Color, t: PieceType) => b.filter((p) => p?.color === c && p.type === t).length;
  for (let i = 1; i < boards.length; i++) {
    const [prev, next] = [boards[i - 1]!, boards[i]!];
    for (const c of ['w', 'b'] as const) {
      // A side that lost no piece at all only moved or promoted.
      if (next.filter((p) => p?.color === c).length === prev.filter((p) => p?.color === c).length) continue;
      const type = (['q', 'r', 'b', 'n', 'p'] as const).find((t) => count(next, c, t) < count(prev, c, t));
      if (type) lost[c].push(type);
    }
  }
  const order = 'qrbnp';
  for (const c of ['w', 'b'] as const) lost[c].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return lost;
}

export interface LineRelation {
  attacker: number;
  front: number;
  back: number;
}

/** Slider → enemy piece → second enemy piece alignments; the caller decides pin vs skewer. */
export function lineRelations(board: Board, attacker: Color): LineRelation[] {
  const out: LineRelation[] = [];
  for (let s = 0; s < 64; s++) {
    const p = board[s];
    if (!p || p.color !== attacker) continue;
    for (const [f, r] of rayDirs(p.type)) {
      let front = -1;
      let q = step(s, f, r);
      while (q >= 0) {
        const hit = board[q];
        if (hit) {
          if (hit.color === attacker) break;
          if (front < 0) front = q;
          else {
            out.push({ attacker: s, front, back: q });
            break;
          }
        }
        q = step(q, f, r);
      }
    }
  }
  return out;
}

export const isPin = (b: Board, r: LineRelation) =>
  b[r.front]!.type !== 'k' && PIECE_VALUE[b[r.back]!.type] > PIECE_VALUE[b[r.front]!.type];
export const isSkewer = (b: Board, r: LineRelation) =>
  PIECE_VALUE[b[r.front]!.type] > PIECE_VALUE[b[r.back]!.type] &&
  PIECE_VALUE[b[r.front]!.type] > PIECE_VALUE[b[r.attacker]!.type];
