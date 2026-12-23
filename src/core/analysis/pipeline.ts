/**
 * The one shared analysis pipeline. Imported, sparring, training and scenario games all
 * go through analyzeGame(); only the stored source and assistance record differ.
 */
import { Chess } from 'chess.js';
import type {
  AnalysisPreset,
  Color,
  EngineEvaluation,
  Game,
  GameAnalysis,
  MoveAnalysis,
  MoveClass,
  Phase,
  Score,
} from '@/types';
import { hangingPieces, parseBoard, PIECE_VALUE, toIndex, turnOf } from '../chess/board';
import { fenBefore, lineToSan, phaseOf } from '../chess/game';
import type { OpeningBook } from '../chess/openings';
import {
  ANALYSIS_VERSION,
  classify,
  gameAccuracy,
  isError,
  isSerious,
  lossOf,
  moveAccuracy,
} from '../classification/classify';
import { aborted, type Evaluator } from '../engine/engine';
import { enginePositionAt } from '../engine/position';
import { expectedScore } from '../engine/score';
import { findCause, leadMotif } from '../tactics/cause';

export const PRESETS: Record<AnalysisPreset, { nodes: number; multipv: number; verifyFactor: number }> = {
  quick: { nodes: 25_000, multipv: 2, verifyFactor: 4 },
  standard: { nodes: 100_000, multipv: 2, verifyFactor: 4 },
  deep: { nodes: 400_000, multipv: 3, verifyFactor: 3 },
};

export interface AnalyzeOptions {
  preset: AnalysisPreset;
  /** Device profile multiplier on node budgets. */
  scale?: number;
  signal?: AbortSignal;
  priority?: number;
  /** Awaited between positions, which is how pause works. */
  gate?: () => Promise<void>;
  onProgress?: (done: number, total: number, scores: Score[]) => void;
}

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

export async function analyzeGame(
  game: Game,
  engine: Evaluator,
  book: OpeningBook,
  opts: AnalyzeOptions,
): Promise<GameAnalysis> {
  const preset = PRESETS[opts.preset];
  const nodes = Math.round(preset.nodes * (opts.scale ?? 1));
  const n = game.moves.length;
  const evals: EngineEvaluation[] = [];
  const check = async () => {
    await opts.gate?.();
    if (opts.signal?.aborted) throw aborted();
  };
  const evalAt = (ply: number, factor = 1) =>
    engine.evaluate(enginePositionAt(game, ply), {
      nodes: nodes * factor,
      multipv: preset.multipv,
      signal: opts.signal,
      priority: opts.priority ?? 3,
    });

  const total = n + 1;
  for (let ply = 0; ply <= n; ply++) {
    await check();
    evals.push(await evalAt(ply));
    opts.onProgress?.(
      ply + 1,
      total,
      evals.map((e) => e.lines[0]!.score),
    );
  }

  const { bookPly } = book.identify(game.moves);
  const fromStart = game.initialFen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w');
  const moves: MoveAnalysis[] = [];
  const verifiedPly = new Set<number>();
  const deepen = async (ply: number) => {
    if (verifiedPly.has(ply)) return;
    await check();
    evals[ply] = await evalAt(ply, preset.verifyFactor);
    verifiedPly.add(ply);
  };

  for (let ply = 1; ply <= n; ply++) {
    const gm = game.moves[ply - 1]!;
    const fen = fenBefore(game, ply);
    const color = turnOf(fen);
    const inBook = fromStart && ply <= bookPly;
    const read = () => {
      const b = evals[ply - 1]!;
      const a = evals[ply]!;
      const best = b.lines[0]!;
      const eb = expectedScore(best.score, color);
      const ea = expectedScore(a.lines[0]!.score, color);
      const playedIsBest = best.moves[0] === gm.uci;
      const second = b.lines[1] ? expectedScore(b.lines[1].score, color) : null;
      return { b, a, best, eb, ea: playedIsBest ? eb : ea, playedIsBest, second };
    };
    let s = read();
    // Anything we are about to criticise or celebrate gets a deeper look first.
    const interesting = () => {
      const loss = lossOf({ expectedBefore: s.eb, expectedAfter: s.ea, playedIsBest: s.playedIsBest });
      const gap = s.second === null ? 0 : s.eb - s.second;
      return loss >= 0.08 || (loss < 0.02 && gap >= 0.12 && !inBook);
    };
    if (interesting()) {
      await deepen(ply - 1);
      await deepen(ply);
      s = read();
    }
    const verified = verifiedPly.has(ply - 1) && verifiedPly.has(ply);
    const legal = new Chess(fen).moves().length;
    const prev = moves[ply - 2];
    const prevUci = game.moves[ply - 2]?.uci;
    const input = {
      expectedBefore: s.eb,
      expectedAfter: s.ea,
      expectedSecond: s.second,
      playedIsBest: s.playedIsBest,
      legalMoves: legal,
      inBook,
      opponentLoss: prev?.loss ?? 0,
      sacrifice: verified ? sacrificeOf(fen, gm.uci, color) : 0,
      isRecapture:
        !!prevUci && prevUci.slice(2, 4) === gm.uci.slice(2, 4) && game.moves[ply - 2]!.san.includes('x'),
      verified,
    };
    const classification: MoveClass = classify(input);
    const loss = lossOf(input);
    const scored = classification !== 'forced' && classification !== 'book';
    const reply = s.a.lines[0]!.moves;
    const bestLine = s.best.moves;
    const lead = leadMotif(fen, [gm.uci, ...reply]);
    moves.push({
      ply,
      color,
      san: gm.san,
      uci: gm.uci,
      phase: phaseOf(fen, ply),
      classification,
      expectedBefore: s.eb,
      expectedAfter: s.ea,
      loss,
      accuracy: moveAccuracy(loss),
      scored,
      scoreBefore: s.best.score,
      scoreAfter: s.a.lines[0]!.score,
      bestUci: bestLine[0] ?? null,
      bestSan: lineToSan(fen, bestLine, 1)[0] ?? null,
      bestLine: lineToSan(fen, bestLine, 10),
      altLines: s.b.lines.map((l) => ({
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
              scoreAfter: s.a.lines[0]!.score,
            })
          : undefined,
      verified,
    });
  }

  return {
    gameId: game.id,
    profileId: game.profileId,
    version: ANALYSIS_VERSION,
    preset: opts.preset,
    engine: evals.find((e) => e.engine !== 'rules')?.engine ?? 'rules',
    createdAt: Date.now(),
    moves,
    scores: evals.map((e) => e.lines[0]!.score),
    ...summarise(moves, game.playerColor),
  };
}

export function summarise(moves: MoveAnalysis[], focus: Color | null) {
  const acc = (c: Color, phase?: Phase) =>
    gameAccuracy(
      moves.filter((m) => m.color === c && m.scored && (!phase || m.phase === phase)).map((m) => m.accuracy),
    );
  const phases: Phase[] = ['opening', 'middlegame', 'endgame'];
  const phaseAccuracy = { w: {}, b: {} } as GameAnalysis['phaseAccuracy'];
  const counts = { w: {}, b: {} } as GameAnalysis['counts'];
  for (const c of ['w', 'b'] as Color[]) {
    for (const p of phases) {
      const v = acc(c, p);
      if (v !== null) phaseAccuracy[c][p] = v;
    }
    for (const m of moves)
      if (m.color === c) counts[c][m.classification] = (counts[c][m.classification] ?? 0) + 1;
  }
  return {
    accuracy: { w: acc('w'), b: acc('b') },
    phaseAccuracy,
    counts,
    keyPlies: keyMoments(moves, focus),
    turningPoint: turningPoint(moves),
  };
}

/**
 * Up to three moments worth studying. Cost matters most, but a mistake we can explain
 * concretely teaches more than one we cannot, and a decided game teaches less.
 */
export function keyMoments(moves: MoveAnalysis[], focus: Color | null): number[] {
  return moves
    .filter((m) => (!focus || m.color === focus) && isSerious(m.classification))
    .map((m) => ({
      ply: m.ply,
      w: m.loss * (m.cause && m.cause.kind !== 'unclear' ? 1 : 0.55) * (m.expectedBefore < 0.12 ? 0.4 : 1),
    }))
    .sort((a, b) => b.w - a.w)
    .slice(0, 3)
    .map((x) => x.ply);
}

/** The move after which the likely result changed the most and stayed changed for three moves. */
export function turningPoint(moves: MoveAnalysis[]): number | null {
  const white = (m: MoveAnalysis, after: boolean) => {
    const e = after ? m.expectedAfter : m.expectedBefore;
    return m.color === 'w' ? e : 1 - e;
  };
  let best: { ply: number; size: number } | null = null;
  moves.forEach((m, i) => {
    if (m.loss < 0.12) return;
    const later = moves[Math.min(i + 5, moves.length - 1)]!;
    const from = white(m, false);
    const lasting = Math.abs(from - white(later, true));
    const size = Math.min(m.loss, lasting);
    if (lasting >= 0.12 && (!best || size > best.size)) best = { ply: m.ply, size };
  });
  return (best as { ply: number } | null)?.ply ?? null;
}
