import { useEffect, useState } from 'react';
import type { EnginePosition } from '@/core/engine/engine';
import { isAbort, positionKey } from '@/core/engine/engine';
import { engine, perf } from '@/services/runtime';
import type { EngineEvaluation } from '@/types';

export interface LiveOptions {
  enabled: boolean;
  multipv: number;
  nodes: number;
  infinite?: boolean;
}

/** Evaluates a position as it changes; results for older positions are never returned. */
export function useLiveEval(pos: EnginePosition | null, o: LiveOptions) {
  const key = pos ? positionKey(pos) : '';
  const [state, setState] = useState<{ key: string; value: EngineEvaluation; done: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { enabled, multipv, nodes, infinite } = o;
  useEffect(() => {
    if (!enabled || !key) return;
    const ctl = new AbortController();
    const [fen, moves] = key.split('|') as [string, string];
    let last = 0;
    setError(null);
    const timer = setTimeout(() => {
      engine
        .evaluate(
          { fen, moves: moves ? moves.split(' ') : [] },
          {
            multipv,
            nodes: infinite ? undefined : Math.round(nodes * perf().scale),
            infinite,
            priority: 1,
            signal: ctl.signal,
            onProgress: (value) => {
              if (Date.now() - last < 120 || ctl.signal.aborted) return;
              last = Date.now();
              setState({ key, value, done: false });
            },
          },
        )
        .then((value) => !ctl.signal.aborted && setState({ key, value, done: true }))
        .catch((e: unknown) => {
          if (!isAbort(e) && !ctl.signal.aborted) setError('The engine could not analyse this position.');
        });
    }, 120);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [key, enabled, multipv, nodes, infinite]);
  const current = enabled && state?.key === key ? state : null;
  return { evaluation: current?.value ?? null, done: current?.done ?? false, error };
}
