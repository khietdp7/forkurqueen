/**
 * The one shared analysis pipeline. Imported, sparring, training and scenario games all
 * go through analyzeGame(); only the stored source and assistance record differ.
 */
import type {
  AnalysisPreset,
  Color,
  EngineEvaluation,
  Game,
  GameAnalysis,
  MoveAnalysis,
  Phase,
  Score,
} from '@/types';
import { fenBefore } from '../chess/game';
import type { OpeningBook } from '../chess/openings';
import { ANALYSIS_VERSION, gameAccuracy, isSerious } from '../classification/classify';
import { aborted, type Evaluator } from '../engine/engine';
import { enginePositionAt } from '../engine/position';
import { compare, judgeMove } from './judge';

export const PRESETS: Record<AnalysisPreset, { nodes: number; multipv: number; verifyFactor: number }> = {
  quick: { nodes: 40_000, multipv: 2, verifyFactor: 4 },
  standard: { nodes: 250_000, multipv: 3, verifyFactor: 4 },
  deep: { nodes: 1_000_000, multipv: 3, verifyFactor: 3 },
};

/** Every move that would be called an inaccuracy or worse is above this, so all of them are searched twice. */
const VERIFY_LOSS = 0.04;

export interface AnalyzeOptions {
  preset: AnalysisPreset;
  /** Device profile multiplier on node budgets. */
  scale?: number;
  /** How many positions the engine can work on at once. */
  width?: number;
  signal?: AbortSignal;
  priority?: number;
  /** Awaited between positions, which is how pause works. */
  gate?: () => Promise<void>;
  onProgress?: (done: number, total: number, scores: Score[]) => void;
}

/** Runs `job` over all items, `width` at a time. The first failure stops the rest. */
async function inParallel<T>(items: T[], width: number, job: (item: T) => Promise<void>) {
  let next = 0;
  let failed = false;
  const lane = async () => {
    while (next < items.length && !failed) {
      try {
        await job(items[next++]!);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, lane));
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
  const width = Math.max(1, opts.width ?? 1);
  const evals: EngineEvaluation[] = [];
  const evalAt = async (ply: number, factor = 1) => {
    await opts.gate?.();
    if (opts.signal?.aborted) throw aborted();
    evals[ply] = await engine.evaluate(enginePositionAt(game, ply), {
      nodes: nodes * factor,
      multipv: preset.multipv,
      signal: opts.signal,
      priority: opts.priority ?? 3,
    });
  };

  let done = 0;
  await inParallel(
    Array.from({ length: n + 1 }, (_, i) => i),
    width,
    async (ply) => {
      await evalAt(ply);
      done++;
      // Positions can finish out of order; the graph only gets the unbroken part.
      let ready = 0;
      while (evals[ready]) ready++;
      opts.onProgress?.(
        done,
        n + 1,
        evals.slice(0, ready).map((e) => e.lines[0]!.score),
      );
    },
  );

  const { bookPly } = book.identify(game.moves);
  const fromStart = game.initialFen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w');
  const inBook = (ply: number) => fromStart && ply <= bookPly;
  const verified = new Set<number>();
  // Anything we are about to criticise or celebrate gets a deeper look first. A deeper result can make a
  // neighbour interesting too, so repeat until nothing new turns up.
  for (;;) {
    const again = new Set<number>();
    for (let ply = 1; ply <= n; ply++) {
      const s = compare(fenBefore(game, ply), game.moves[ply - 1]!.uci, evals[ply - 1]!, evals[ply]!);
      if (s.loss >= VERIFY_LOSS || (s.loss < 0.02 && s.gap >= 0.12 && !inBook(ply)))
        [ply - 1, ply].forEach((p) => !verified.has(p) && again.add(p));
    }
    if (!again.size) break;
    await inParallel([...again], width, async (ply) => {
      await evalAt(ply, preset.verifyFactor);
      verified.add(ply);
    });
  }

  const moves: MoveAnalysis[] = [];
  for (let ply = 1; ply <= n; ply++)
    moves.push(
      judgeMove({
        fen: fenBefore(game, ply),
        move: { ...game.moves[ply - 1]!, ply },
        previous: game.moves[ply - 2],
        before: evals[ply - 1]!,
        after: evals[ply]!,
        inBook: inBook(ply),
        opponentLoss: moves[ply - 2]?.loss ?? 0,
        verified: verified.has(ply - 1) && verified.has(ply),
      }),
    );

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
