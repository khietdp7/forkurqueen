/** Turns two engine evaluations, before and after a move, into a verdict. Used by game reviews and what-if boards. */
import { Chess } from 'chess.js';
import type { Color, EngineEvaluation, GameMove, MoveAnalysis } from '@/types';
import { hangingPieces, parseBoard, PIECE_VALUE, toIndex, turnOf } from '../chess/board';
import { lineToSan, phaseOf } from '../chess/game';
import { classify, isError, lossOf, moveAccuracy } from '../classification/classify';
import { expectedScore } from '../engine/score';
import { findCause, leadMotif } from '../tactics/cause';

/** Net piece material (pawns) a move leaves on offer; 0 when it is under two pawns. */
function sacrificeOf(fen: string, uci: string, mover: Color): number {
  const c = new Chess(fen);
  c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const before = parseBoard(fen);
  const after = parseBoard(c.fen());
  const captured = before[toIndex(uci.slice(2, 4))];
  const offered = hangingPieces(after, mover).filter((h) => h.piece.type !== 'p')[0];
  if (!offered) return 0;
  const net = offered.gain - (captured ? PIECE_VALUE[captured.type] : 0);
  return net >= 2 ? net : 0;
}

export function compare(fen: string, uci: string, before: EngineEvaluation, after: EngineEvaluation) {
  const color = turnOf(fen);
  const best = before.lines[0]!;
  const eb = expectedScore(best.score, color);
  const playedIsBest = best.moves[0] === uci;
  const ea = playedIsBest ? eb : expectedScore(after.lines[0]!.score, color);
  const second = before.lines[1] ? expectedScore(before.lines[1].score, color) : null;
  return {
    color,
    best,
    eb,
    ea,
    playedIsBest,
    second,
    loss: lossOf({ expectedBefore: eb, expectedAfter: ea, playedIsBest }),
    gap: second === null ? 0 : eb - second,
  };
}

export interface JudgeInput {
  fen: string;
  move: GameMove;
  previous?: Pick<GameMove, 'san' | 'uci'>;
  before: EngineEvaluation;
  after: EngineEvaluation;
  inBook: boolean;
  /** Expected score the opponent gave away on the move before this one. */
  opponentLoss: number;
  /** Both evaluations come from the deeper, second search. */
  verified: boolean;
}

export function judgeMove(x: JudgeInput): MoveAnalysis {
  const { fen, move: gm, previous: prev, verified } = x;
  const s = compare(fen, gm.uci, x.before, x.after);
  const input = {
    expectedBefore: s.eb,
    expectedAfter: s.ea,
    expectedSecond: s.second,
    playedIsBest: s.playedIsBest,
    legalMoves: new Chess(fen).moves().length,
    inBook: x.inBook,
    opponentLoss: x.opponentLoss,
    sacrifice: verified ? sacrificeOf(fen, gm.uci, s.color) : 0,
    isRecapture: !!prev && prev.uci.slice(2, 4) === gm.uci.slice(2, 4) && prev.san.includes('x'),
    verified,
  };
  const classification = classify(input);
  const reply = x.after.lines[0]!.moves;
  const bestLine = s.best.moves;
  const lead = leadMotif(fen, [gm.uci, ...reply]);
  return {
    ply: gm.ply,
    color: s.color,
    san: gm.san,
    uci: gm.uci,
    phase: phaseOf(fen, gm.ply),
    classification,
    expectedBefore: s.eb,
    expectedAfter: s.ea,
    loss: s.loss,
    accuracy: moveAccuracy(s.loss),
    scored: classification !== 'forced' && classification !== 'book',
    scoreBefore: s.best.score,
    scoreAfter: x.after.lines[0]!.score,
    bestUci: bestLine[0] ?? null,
    bestSan: lineToSan(fen, bestLine, 1)[0] ?? null,
    bestLine: lineToSan(fen, bestLine, 10),
    altLines: x.before.lines.map((l) => ({
      score: l.score,
      uci: l.moves.slice(0, 10),
      san: lineToSan(fen, l.moves, 10),
    })),
    replyLine: lineToSan(gm.fenAfter, reply, 10),
    replyUci: reply.slice(0, 10),
    events: lead ? [lead] : [],
    cause:
      isError(classification) && !s.playedIsBest
        ? findCause({
            fen,
            played: gm.uci,
            bestLine,
            replyLine: reply,
            scoreBefore: s.best.score,
            scoreAfter: x.after.lines[0]!.score,
          })
        : undefined,
    verified,
  };
}
