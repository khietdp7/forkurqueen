/** Runs the shipped WASM engine under Node, for scripts and integration tests. */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { UciTransport } from '../src/core/engine/engine';

const path = fileURLToPath(new URL('../public/engine/stockfish-19-lite-single.js', import.meta.url));

export function nodeTransport(): UciTransport {
  // package.json is type:module, so evaluate the CommonJS engine file through require().
  const child = spawn(process.execPath, [path], { stdio: 'pipe' });
  child.stderr.on('data', () => {});
  const rl = createInterface({ input: child.stdout });
  rl.setMaxListeners(0);
  return {
    send: (c) => child.stdin.write(c + '\n'),
    onLine: (cb) => void rl.on('line', cb),
    onError: (cb) => void child.on('error', cb),
    terminate: () => void child.kill(),
  };
}
