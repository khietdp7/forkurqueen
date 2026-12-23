import type { Game } from '@/types';
import type { EnginePosition } from './engine';

/**
 * Engine input for the position after `ply` half-moves: the FEN at the last irreversible
 * move plus the moves since. Keeps repetition context while staying cache-friendly.
 */
export function enginePositionAt(g: Pick<Game, 'initialFen' | 'moves'>, ply: number): EnginePosition {
  let start = ply;
  const fenOf = (p: number) => (p === 0 ? g.initialFen : g.moves[p - 1]!.fenAfter);
  const halfmove = (fen: string) => Number(fen.split(' ')[4] ?? 0);
  while (start > 0 && halfmove(fenOf(start)) > 0) start--;
  return { fen: fenOf(start), moves: g.moves.slice(start, ply).map((m) => m.uci) };
}

export const fromFen = (fen: string): EnginePosition => ({ fen, moves: [] });
