import { Chess } from 'chess.js';
import type { EngineEvaluation, SearchBudget } from '@/types';
import { turnOf } from '../chess/board';
import { InfoCollector } from './uci';

/** Anything that can carry UCI text: a Web Worker in the app, a child process or a fake in tests. */
export interface UciTransport {
  send(cmd: string): void;
  onLine(cb: (line: string) => void): void;
  onError(cb: (e: Error) => void): void;
  terminate(): void;
}

export interface EnginePosition {
  /** FEN at the last irreversible move (or any start). */
  fen: string;
  /** Moves since, so the engine can see repetitions. */
  moves: string[];
}

export interface EvaluateOptions extends SearchBudget {
  signal?: AbortSignal;
  onProgress?: (e: EngineEvaluation) => void;
  /** Lower runs first. 0 = user is waiting, 5 = background. */
  priority?: number;
  searchMoves?: string[];
}

export interface EvalCache {
  get(key: string): Promise<EngineEvaluation | undefined>;
  put(key: string, e: EngineEvaluation): Promise<void>;
}

/** Interface the pipeline depends on, so tests can inject scripted evaluations. */
export interface Evaluator {
  evaluate(pos: EnginePosition, opts: EvaluateOptions): Promise<EngineEvaluation>;
}

export class EngineError extends Error {}
export const aborted = () => new DOMException('Search cancelled', 'AbortError');
export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

interface Job {
  id: number;
  pos: EnginePosition;
  finalFen: string;
  opts: EvaluateOptions;
  key: string;
  resolve: (e: EngineEvaluation) => void;
  reject: (e: unknown) => void;
  collector: InfoCollector;
  cancelled: boolean;
}

export const positionKey = (p: EnginePosition) => `${p.fen}|${p.moves.join(' ')}`;

const budgetKey = (o: SearchBudget & { searchMoves?: string[] }) =>
  `n${o.nodes ?? '-'}t${o.movetimeMs ?? '-'}d${o.depth ?? '-'}m${o.multipv}` +
  (o.searchMoves ? `s${o.searchMoves.join(',')}` : '');

/**
 * One engine, one search at a time, priority queue in front.
 *
 * Stale-result safety: a new `go` is only sent after the previous search's `bestmove`
 * has arrived, so every info line belongs to the job in `current` by construction.
 */
export class Engine implements Evaluator {
  private transport: UciTransport | null = null;
  private ready: Promise<void> | null = null;
  private readyFail: ((e: Error) => void) | null = null;
  private waiters: { token: string; done: () => void }[] = [];
  private queue: Job[] = [];
  private current: Job | null = null;
  private nextId = 1;
  private multipv = 0;
  private hash = 0;
  private starting = false;
  name = 'Stockfish';

  constructor(
    private createTransport: () => UciTransport,
    private cache?: EvalCache,
    private hashMb = 32,
  ) {}

  setHash(mb: number) {
    this.hashMb = mb;
  }

  init(): Promise<void> {
    this.ready ??= this.boot().catch((e: unknown) => {
      this.reset();
      throw e;
    });
    return this.ready;
  }

  private async boot() {
    const t = this.createTransport();
    this.transport = t;
    t.onLine((l) => this.onLine(l));
    t.onError((e) => this.crash(e));
    await this.handshake('uci', 'uciok');
    await this.handshake('ucinewgame\nisready', 'readyok');
  }

  private handshake(cmd: string, token: string, timeout = 30_000): Promise<void> {
    return new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new EngineError('The engine did not respond.')), timeout);
      this.readyFail = (e) => {
        clearTimeout(timer);
        rej(e);
      };
      this.waiters.push({
        token,
        done: () => {
          clearTimeout(timer);
          this.readyFail = null;
          res();
        },
      });
      cmd.split('\n').forEach((c) => this.transport!.send(c));
    });
  }

  private onLine(line: string) {
    if (line.startsWith('id name ')) this.name = line.slice(8).trim();
    const w = this.waiters.findIndex((x) => line.startsWith(x.token));
    if (w >= 0) this.waiters.splice(w, 1)[0]!.done();
    const job = this.current;
    if (!job) return;
    if (line.startsWith('info ')) {
      if (job.collector.add(line) && !job.cancelled && job.opts.onProgress)
        job.opts.onProgress(this.result(job));
    } else if (line.startsWith('bestmove')) {
      this.current = null;
      if (!job.cancelled) {
        const best = line.split(' ')[1];
        const r = this.result(job);
        if (!r.lines.length && best && best !== '(none)')
          r.lines = [{ score: { kind: 'cp', cp: 0 }, moves: [best] }];
        if (!r.lines.length) job.reject(new EngineError('The engine returned no line.'));
        else {
          if (this.cache && !job.opts.infinite) void this.cache.put(job.key, r).catch(() => {});
          job.resolve(r);
        }
      }
      this.pump();
    }
  }

  private result(job: Job): EngineEvaluation {
    const { nodes, movetimeMs, depth, multipv, infinite } = job.opts;
    return {
      positionKey: positionKey(job.pos),
      fen: job.finalFen,
      lines: job.collector.lines(),
      depth: job.collector.depth,
      nodes: job.collector.nodes,
      budget: { nodes, movetimeMs, depth, multipv, infinite },
      engine: this.name,
    };
  }

  private crash(e: Error) {
    const err = new EngineError(`Engine failure: ${e.message}`);
    this.readyFail?.(err);
    const jobs = [...(this.current ? [this.current] : []), ...this.queue];
    this.current = null;
    this.queue = [];
    jobs.forEach((j) => j.reject(err));
    this.reset();
  }

  /** Next call to evaluate() boots a fresh engine. */
  private reset() {
    this.transport?.terminate();
    this.transport = null;
    this.ready = null;
    this.waiters = [];
    this.multipv = 0;
    this.hash = 0;
  }

  async evaluate(pos: EnginePosition, opts: EvaluateOptions): Promise<EngineEvaluation> {
    if (opts.signal?.aborted) throw aborted();
    const c = new Chess(pos.fen);
    for (const m of pos.moves) c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    const finalFen = c.fen();
    const base = {
      positionKey: positionKey(pos),
      fen: finalFen,
      depth: 0,
      nodes: 0,
      budget: opts,
      engine: 'rules',
    };
    const strip = { ...base, budget: { multipv: opts.multipv, nodes: opts.nodes } };
    if (c.isCheckmate())
      return {
        ...strip,
        lines: [{ score: { kind: 'mate', moves: 0, winner: c.turn() === 'w' ? 'b' : 'w' }, moves: [] }],
      };
    if (c.isStalemate() || c.isInsufficientMaterial())
      return { ...strip, lines: [{ score: { kind: 'cp', cp: 0 }, moves: [] }] };

    const key = `sf19l|${budgetKey(opts)}|${positionKey(pos)}`;
    if (this.cache && !opts.infinite) {
      const hit = await this.cache.get(key).catch(() => undefined);
      if (opts.signal?.aborted) throw aborted();
      if (hit) return hit;
    }
    return new Promise((resolve, reject) => {
      const job: Job = {
        id: this.nextId++,
        pos,
        finalFen,
        opts,
        key,
        resolve,
        reject,
        collector: new InfoCollector(turnOf(finalFen)),
        cancelled: false,
      };
      opts.signal?.addEventListener('abort', () => this.cancel(job), { once: true });
      this.queue.push(job);
      this.queue.sort((a, b) => (a.opts.priority ?? 1) - (b.opts.priority ?? 1) || a.id - b.id);
      this.pump();
    });
  }

  private cancel(job: Job) {
    if (job.cancelled) return;
    const i = this.queue.indexOf(job);
    if (i >= 0) this.queue.splice(i, 1);
    else if (this.current === job) {
      if (job.opts.infinite && job.collector.lines().length) {
        // An unlimited search has no natural end: stopping it is how it completes.
        this.transport?.send('stop');
        return;
      }
      this.transport?.send('stop');
    } else return;
    job.cancelled = true;
    job.reject(aborted());
  }

  private pump() {
    if (this.current || this.starting || !this.queue.length) return;
    this.starting = true;
    this.init().then(
      () => {
        this.starting = false;
        const job = this.queue.shift();
        if (!job || !this.transport) return;
        this.current = job;
        const { opts } = job;
        const send = (s: string) => this.transport!.send(s);
        if (this.hash !== this.hashMb) send(`setoption name Hash value ${(this.hash = this.hashMb)}`);
        if (this.multipv !== opts.multipv)
          send(`setoption name MultiPV value ${(this.multipv = opts.multipv)}`);
        send(`position fen ${job.pos.fen}${job.pos.moves.length ? ` moves ${job.pos.moves.join(' ')}` : ''}`);
        const limits = [
          opts.infinite ? 'infinite' : '',
          opts.nodes ? `nodes ${opts.nodes}` : '',
          opts.movetimeMs ? `movetime ${opts.movetimeMs}` : '',
          opts.depth ? `depth ${opts.depth}` : '',
          opts.searchMoves?.length ? `searchmoves ${opts.searchMoves.join(' ')}` : '',
        ].filter(Boolean);
        send(`go ${limits.join(' ')}`);
      },
      (e: unknown) => {
        this.starting = false;
        const jobs = this.queue;
        this.queue = [];
        jobs.forEach((j) => j.reject(e));
      },
    );
  }

  dispose() {
    this.crash(new Error('disposed'));
  }
}
