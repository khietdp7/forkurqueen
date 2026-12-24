import { useEffect, useState } from 'react';
import { judgeMove } from '@/core/analysis/judge';
import { fenBefore } from '@/core/chess/game';
import { loadOpenings } from '@/core/chess/openings';
import { isAbort } from '@/core/engine/engine';
import { enginePositionAt } from '@/core/engine/position';
import { perf, pool } from '@/services/runtime';
import type { Game, MoveAnalysis } from '@/types';

/** Judges the last move of a line on demand, with the same rules as a game review. */
export function useVerdict(line: Pick<Game, 'initialFen' | 'moves'>, enabled: boolean) {
  const n = line.moves.length;
  const key = `${line.initialFen}|${line.moves.map((m) => m.uci).join(' ')}`;
  const [state, setState] = useState<{ key: string; move: MoveAnalysis | null } | null>(null);
  useEffect(() => {
    if (!enabled || !n) return;
    const ctl = new AbortController();
    // A short pause, so stepping quickly through moves does not start a search for each.
    const timer = setTimeout(() => {
      const look = (ply: number) =>
        pool.evaluate(enginePositionAt(line, ply), {
          nodes: Math.round(300_000 * perf().scale),
          multipv: 3,
          priority: 0,
          signal: ctl.signal,
        });
      Promise.all([look(n - 1), look(n), loadOpenings()])
        .then(([before, after, book]) => {
          if (ctl.signal.aborted) return;
          const start = line.initialFen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w');
          const move = judgeMove({
            fen: fenBefore(line, n),
            move: { ...line.moves[n - 1]!, ply: n },
            previous: line.moves[n - 2],
            before,
            after,
            inBook: start && n <= book.identify(line.moves).bookPly,
            opponentLoss: 0,
            // One search only, so it never claims a brilliant or great move.
            verified: false,
          });
          setState({ key, move });
        })
        .catch((e: unknown) => {
          if (!isAbort(e) && !ctl.signal.aborted) setState({ key, move: null });
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
    // `key` stands for the whole line, which is rebuilt on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
  const current = enabled && n > 0 && state?.key === key ? state : null;
  return {
    move: current?.move ?? null,
    pending: enabled && n > 0 && !current,
    failed: !!current && !current.move,
  };
}
