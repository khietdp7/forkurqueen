import { type Engine, type EnginePosition, type EvaluateOptions, type Evaluator } from './engine';

/** Several single-threaded engines side by side. Each search still runs on one of them. */
export class EnginePool implements Evaluator {
  private load: number[] = [];
  private engines: Engine[] = [];
  private hash: number | undefined;

  constructor(
    private create: () => Engine,
    private width: () => number,
  ) {}

  get size() {
    return Math.max(1, this.width());
  }

  /** Shares the memory between the engines, with a floor below which they search badly. */
  setHash(mb: number) {
    this.hash = Math.max(16, Math.floor(mb / this.size));
    this.engines.forEach((e) => e.setHash(this.hash!));
  }

  async evaluate(pos: EnginePosition, opts: EvaluateOptions) {
    // The least busy engine; a new one starts only when all running ones have work.
    let i = this.load.findIndex((n) => n === 0);
    if (i < 0 && this.engines.length < this.size) {
      const e = this.create();
      if (this.hash) e.setHash(this.hash);
      i = this.engines.push(e) - 1;
      this.load[i] = 0;
    }
    if (i < 0) i = this.load.indexOf(Math.min(...this.load));
    this.load[i]!++;
    const engine = this.engines[i]!;
    try {
      return await engine.evaluate(pos, opts);
    } finally {
      const now = this.engines.indexOf(engine);
      if (now >= 0) this.load[now]!--;
    }
  }

  /** Frees the memory of idle engines. They start again when needed. */
  trim(keep = 1) {
    for (let i = this.engines.length - 1; i >= keep; i--)
      if (!this.load[i]) {
        this.engines.splice(i, 1)[0]!.dispose();
        this.load.splice(i, 1);
      }
  }
}
