/**
 * What a move does, as a phrase that follows "It" or the move itself: "protects the knight on e5".
 * Each answer is a fact checked on the board or in the engine's line. Null when there is none.
 */
import { Chess } from 'chess.js';
import {
  attacksFrom,
  other,
  parseBoard,
  PIECE_NAME,
  PIECE_VALUE,
  seeCapture,
  toIndex,
  turnOf,
} from '../chess/board';
import { playUci } from '../chess/game';
import { lineMaterial } from './cause';
import { threatsAgainst } from './motifs';
import { purposeOf } from './purpose';

export function ideaOf(fen: string, line: string[], previousTo?: string): string | null {
  const c = new Chess(fen);
  const wasCheck = c.inCheck();
  const m = line[0] ? playUci(c, line[0]) : null;
  if (!m) return null;
  if (c.isCheckmate()) return 'is checkmate';
  const side = turnOf(fen);
  const after = c.fen();
  const board = parseBoard(fen);
  const piece = PIECE_NAME[m.piece];

  const mine = { before: threatsAgainst(fen, side), after: threatsAgainst(after, side) };
  const loses = (list: typeof mine.after, sq: string) =>
    list.some((t) => t.kind === 'capture' && t.square === sq && t.gain >= 1);
  const mate = (list: typeof mine.after) => list.some((t) => t.kind === 'mate');
  if (mate(mine.before) && !mate(mine.after)) return 'stops a mating threat';

  if (m.captured) {
    const taken = PIECE_NAME[m.captured];
    // En passant takes a pawn that does not stand on the target square.
    const net = seeCapture(board, toIndex(m.from), toIndex(m.to)) + (m.isEnPassant() ? 1 : 0);
    if (previousTo === m.to) return `takes back on ${m.to}`;
    // The exchange has to hold up in the engine's line as well as on the square itself.
    if (net >= 1 && lineMaterial(fen, line) >= 1)
      return net === PIECE_VALUE[m.captured]
        ? `takes the ${taken} on ${m.to}, which was not protected well enough`
        : `wins material by taking the ${taken} on ${m.to}`;
    if (net === 0) return `offers an even trade on ${m.to}`;
    return `takes the ${taken} on ${m.to}`;
  }
  if (m.promotion) return `turns the pawn into a ${PIECE_NAME[m.promotion]}`;
  if (m.isKingsideCastle() || m.isQueensideCastle())
    return 'moves the king away from the centre and brings a rook into play';
  if (wasCheck) return m.piece === 'k' ? 'steps out of check' : 'blocks the check';
  if (loses(mine.before, m.from) && !loses(mine.after, m.to)) return `moves the ${piece} out of danger`;
  const saved = mine.before.find(
    (t) => t.kind === 'capture' && t.gain >= 1 && t.square !== m.from && !loses(mine.after, t.square),
  );
  // In check the opponent cannot carry out a threat yet, so nothing is settled.
  if (saved && !c.inCheck())
    return `takes care of the ${saved.piece} on ${saved.square}, which was in danger`;

  const enemy = other(side);
  if (!c.inCheck()) {
    const old = threatsAgainst(fen, enemy);
    const now = threatsAgainst(after, enemy);
    if (mate(now) && !mate(old)) return 'threatens checkmate on the next move';
    const target = now.find((t) => t.kind === 'capture' && t.gain >= 1 && !loses(old, t.square));
    if (target) return `attacks the ${target.piece} on ${target.square}`;
  } else return 'gives check';

  const p = purposeOf({ fen, fenAfter: after, bestLine: [line[0]!], replyLine: [] });
  switch (p?.kind) {
    case 'develop':
      return `brings the ${piece} into play`;
    case 'open-file':
      return `puts the rook on the ${p.square}-file, where no pawns are in its way`;
    case 'centre':
      return 'claims space in the centre';
    case 'king-activity':
      return 'brings the king closer to the action, where it is useful with few pieces left';
    case 'passed-pawn':
      return 'pushes a pawn that no enemy pawn can stop';
  }
  if (m.piece !== 'p' && m.piece !== 'k') {
    const [was, is] = [
      attacksFrom(board, toIndex(m.from)).length,
      attacksFrom(parseBoard(after), toIndex(m.to)).length,
    ];
    if (is >= was + 3) return `gives the ${piece} more room: it reaches ${is} squares instead of ${was}`;
  }
  // Nothing on the board yet, so look at what the engine's line does with the next move.
  if (line.length >= 3) {
    if (!playUci(c, line[1]!)) return null;
    const next = ideaOf(c.fen(), line.slice(2, 3), line[1]!.slice(2, 4));
    if (next && /^(attacks|threatens|wins|takes the|is checkmate)/.test(next)) {
      const san = playUci(c, line[2]!)!.san;
      return `prepares ${san}, which ${next}`;
    }
  }
  return null;
}
