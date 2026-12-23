import { Chess, type Move } from 'chess.js';
import type { Color, Game, GameMove, Phase } from '@/types';
import { parseBoard } from './board';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const uciOf = (m: Pick<Move, 'from' | 'to' | 'promotion'>) => m.from + m.to + (m.promotion ?? '');

/** Applies a UCI move; returns null instead of throwing when illegal. */
export function playUci(chess: Chess, uci: string): Move | null {
  try {
    return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
}

/** Convert a UCI line to SAN, stopping at the first illegal move. */
export function lineToSan(fen: string, uci: string[], max = 12): string[] {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const u of uci.slice(0, max)) {
    const m = playUci(c, u);
    if (!m) break;
    out.push(m.san);
  }
  return out;
}

/** "12. Nf3 Nc6 13. d4" starting from the side to move in `fen`. */
export function numberLine(fen: string, san: string[]): string {
  const parts = fen.split(' ');
  let n = Number(parts[5] ?? 1);
  let white = parts[1] !== 'b';
  return san
    .map((s, i) => {
      const label = white ? `${n}. ` : i === 0 ? `${n}... ` : '';
      if (!white) n++;
      white = !white;
      return label + s;
    })
    .join(' ');
}

export function validateFen(fen: string): string | null {
  try {
    const c = new Chess(fen);
    const [w, b] = [c.findPiece({ type: 'k', color: 'w' }), c.findPiece({ type: 'k', color: 'b' })];
    if (w.length !== 1 || b.length !== 1) return 'Each side needs exactly one king.';
    const waiting = c.turn() === 'w' ? b[0]! : w[0]!;
    if (c.isAttacked(waiting, c.turn())) return 'The side that just moved is still in check.';
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'This is not a valid FEN.';
  }
}

export interface GameEnd {
  result: '1-0' | '0-1' | '1/2-1/2';
  reason: string;
}

/** Automatic endings. Threefold and fifty-move are applied without a claim, as most sites do. */
export function gameEnd(c: Chess): GameEnd | null {
  if (c.isCheckmate()) return { result: c.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
  if (c.isStalemate()) return { result: '1/2-1/2', reason: 'stalemate' };
  if (c.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'insufficient material' };
  if (c.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'repetition' };
  if (c.isDrawByFiftyMoves()) return { result: '1/2-1/2', reason: 'fifty-move rule' };
  return null;
}

/** Phase from remaining non-pawn material and development, not from the move number alone. */
export function phaseOf(fen: string, ply: number): Phase {
  const board = parseBoard(fen);
  let pieces = 0;
  let queens = 0;
  let undeveloped = 0;
  board.forEach((p, s) => {
    if (!p || p.type === 'p' || p.type === 'k') return;
    pieces += p.type === 'q' ? 9 : p.type === 'r' ? 5 : 3;
    if (p.type === 'q') queens++;
    const home = p.color === 'w' ? 0 : 7;
    if ((p.type === 'n' || p.type === 'b') && s >> 3 === home) undeveloped++;
  });
  if (pieces <= 26 || (queens === 0 && pieces <= 32)) return 'endgame';
  if (ply <= 16 || (ply <= 24 && undeveloped >= 3)) return 'opening';
  return 'middlegame';
}

export const fenBefore = (g: Pick<Game, 'initialFen' | 'moves'>, ply: number): string =>
  ply <= 1 ? g.initialFen : g.moves[ply - 2]!.fenAfter;

export const fenAt = (g: Pick<Game, 'initialFen' | 'moves'>, ply: number): string =>
  ply <= 0 ? g.initialFen : g.moves[ply - 1]!.fenAfter;

export function toGameMoves(c: Chess, clocks?: (number | undefined)[]): GameMove[] {
  return c.history({ verbose: true }).map((m, i) => ({
    ply: i + 1,
    san: m.san,
    uci: uciOf(m),
    fenAfter: m.after,
    ...(clocks?.[i] !== undefined ? { clockMs: clocks[i] } : {}),
  }));
}

export const resultFor = (g: Pick<Game, 'result' | 'playerColor'>): 'win' | 'loss' | 'draw' | null => {
  if (g.result === '*' || !g.playerColor) return null;
  if (g.result === '1/2-1/2') return 'draw';
  return (g.result === '1-0') === (g.playerColor === 'w') ? 'win' : 'loss';
};

export const opponentOf = (g: Game) => (g.playerColor === 'b' ? g.white : g.black);
export const opponentElo = (g: Game) => (g.playerColor === 'b' ? g.whiteElo : g.blackElo);
export const moveLabel = (ply: number, color: Color) =>
  `${Math.ceil(ply / 2)}${color === 'w' ? '.' : '...'}`;
