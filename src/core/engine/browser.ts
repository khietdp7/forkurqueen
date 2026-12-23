import type { UciTransport } from './engine';

/** Loads the single-threaded lite build; needs no cross-origin isolation. */
export function workerTransport(): UciTransport {
  const url = new URL('engine/stockfish-19-lite-single.js', document.baseURI);
  const worker = new Worker(url);
  return {
    send: (c) => worker.postMessage(c),
    onLine: (cb) => {
      worker.onmessage = (e: MessageEvent<unknown>) => {
        if (typeof e.data === 'string') e.data.split('\n').forEach((l) => l && cb(l));
      };
    },
    onError: (cb) => {
      worker.onerror = (e) => cb(new Error(e.message || 'worker error'));
    },
    terminate: () => worker.terminate(),
  };
}
