/** Reads what a better move does, for mistakes that are not a tactic. Only facts visible on the board or in the line. */
import type { Color, PieceType } from '@/types';
import { fileOf, parseBoard, PIECE_NAME, rankOf, toIndex, turnOf } from '../chess/board';
import { lineToSan, phaseOf } from '../chess/game';
import { lineMaterial } from './cause';
import { threatsAgainst } from './motifs';

export interface Purpose {
  kind:
    | 'wins-material'
    | 'loses-material'
    | 'castle'
    | 'rescue'
    | 'develop'
    | 'open-file'
    | 'centre'
    | 'king-activity'
    | 'passed-pawn';
  piece: PieceType;
  /** Pawns gained or lost in the supporting line. */
  material?: number;
  square?: string;
}

export function purposeOf(o: {
  fen: string;
  fenAfter: string;
  bestLine: string[];
  replyLine: string[];
}): Purpose | null {
  const best = o.bestLine[0];
  if (!best) return null;
  const board = parseBoard(o.fen);
  const from = toIndex(best.slice(0, 2));
  const to = toIndex(best.slice(2, 4));
  const p = board[from];
  if (!p) return null;
  const side: Color = turnOf(o.fen);
  const piece = p.type;
  const gain = lineMaterial(o.fen, o.bestLine);
  const loss = lineMaterial(o.fenAfter, o.replyLine);
  if (loss >= 1 && loss >= gain) return { kind: 'loses-material', piece, material: loss };
  if (gain >= 1) return { kind: 'wins-material', piece, material: gain };
  if (lineToSan(o.fen, [best])[0]?.startsWith('O-O')) return { kind: 'castle', piece };
  if (threatsAgainst(o.fen, side).some((t) => t.kind === 'capture' && t.square === best.slice(0, 2)))
    return { kind: 'rescue', piece, square: best.slice(0, 2) };
  const phase = phaseOf(o.fen, 99);
  const home = side === 'w' ? 0 : 7;
  if ((piece === 'n' || piece === 'b') && rankOf(from) === home && phase !== 'endgame')
    return { kind: 'develop', piece };
  const pawnsOn = (f: number) => board.filter((x, s) => x?.type === 'p' && fileOf(s) === f).length;
  if (piece === 'r' && fileOf(from) !== fileOf(to) && !pawnsOn(fileOf(to)))
    return { kind: 'open-file', piece, square: 'abcdefgh'[fileOf(to)] };
  if (phase === 'endgame' && piece === 'k') return { kind: 'king-activity', piece };
  if (piece === 'p') {
    const dir = side === 'w' ? 1 : -1;
    const free = !board.some(
      (x, s) =>
        x?.type === 'p' &&
        x.color !== side &&
        Math.abs(fileOf(s) - fileOf(from)) <= 1 &&
        (rankOf(s) - rankOf(from)) * dir > 0,
    );
    if (free && phase === 'endgame') return { kind: 'passed-pawn', piece, square: best.slice(2, 4) };
    if (fileOf(to) >= 2 && fileOf(to) <= 5 && (rankOf(to) === 3 || rankOf(to) === 4))
      return { kind: 'centre', piece, square: best.slice(2, 4) };
  }
  return null;
}

const amount = (n: number) => (n >= 1.5 ? `about ${Math.round(n)} pawns’ worth` : 'a pawn');

export function describePurpose(
  x: Purpose,
  best: string,
  who: { your: string; opponent: string },
): { what: string; spot: string } {
  const piece = PIECE_NAME[x.piece];
  switch (x.kind) {
    case 'loses-material':
      return {
        what: `A few moves later ${who.opponent} would be ${amount(x.material!)} ahead. ${best} avoids that.`,
        spot: 'Follow forcing replies until the captures stop, then count.',
      };
    case 'wins-material':
      return {
        what: `${best} wins ${amount(x.material!)} within a few moves.`,
        spot: 'Look one capture further than feels necessary.',
      };
    case 'castle':
      return {
        what: `${cap(who.your)} king was still in the centre. ${best} gets it to safety and connects the rooks.`,
        spot: 'If nothing is urgent and you can castle, castle.',
      };
    case 'rescue':
      return {
        what: `The ${piece} on ${x.square} was under attack. ${best} takes care of it.`,
        spot: 'Check which of your pieces are attacked before starting a plan.',
      };
    case 'develop':
      return {
        what: `${best} brings a new piece into play. The ${piece} was still at home.`,
        spot: 'In the opening, a new piece out usually beats a second move with an old one.',
      };
    case 'open-file':
      return {
        what: `${best} puts a rook on the ${x.square}-file, where no pawns are in its way.`,
        spot: 'When a file opens, get a rook there first.',
      };
    case 'centre':
      return {
        what: `${best} claims space in the centre, which ${who.your} pieces need.`,
        spot: 'Quiet position? Look at the central pawn moves.',
      };
    case 'king-activity':
      return {
        what: `${best} brings the king into the game. With few pieces left it is a strong one.`,
        spot: 'In endgames, improve the king first.',
      };
    case 'passed-pawn':
      return {
        what: `${best} pushes a pawn no enemy pawn can stop.`,
        spot: 'Passed pawns get stronger with every step. Ask whether yours can move.',
      };
  }
}
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
