import { Chess } from 'chess.js';
import type { OpeningBook } from '../src/core/chess/openings';
import { gameEnd, type GameEnd } from '../src/core/chess/game';
import type { EnginePosition, Evaluator } from '../src/core/engine/engine';
import { chooseMove } from '../src/core/opponents/choose';
import type { OpponentProfile } from '../src/types';

export const position = (c: Chess): EnginePosition => ({ fen: c.fen(), moves: [] });

export async function playGame(
  white: OpponentProfile,
  black: OpponentProfile,
  engine: Evaluator,
  book: OpeningBook,
  maxPlies = 200,
): Promise<{ chess: Chess; end: GameEnd | null; via: Record<string, number> }> {
  const c = new Chess();
  const via: Record<string, number> = {};
  let end = gameEnd(c);
  while (!end && c.history().length < maxPlies) {
    const o = c.turn() === 'w' ? white : black;
    const r = await chooseMove({
      chess: c,
      position: position(c),
      history: c.history(),
      opponent: o,
      engine,
      book,
    });
    via[r.via] = (via[r.via] ?? 0) + 1;
    c.move({ from: r.uci.slice(0, 2), to: r.uci.slice(2, 4), promotion: r.uci[4] });
    end = gameEnd(c);
  }
  return { chess: c, end, via };
}
