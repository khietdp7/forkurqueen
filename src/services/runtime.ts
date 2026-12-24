/** App-wide singletons: the engine and the background analysis queue. */
import { create } from 'zustand';
import { analyzeGame } from '@/core/analysis/pipeline';
import { loadOpenings } from '@/core/chess/openings';
import { ANALYSIS_VERSION } from '@/core/classification/classify';
import { workerTransport } from '@/core/engine/browser';
import { Engine, isAbort } from '@/core/engine/engine';
import { EnginePool } from '@/core/engine/pool';
import { PERFORMANCE, useApp } from '@/app/store';
import type { AnalysisPreset, Score } from '@/types';
import { db, evalCache } from './storage/db';
import { saveAnalysis } from './storage/repo';

export const engine = new Engine(workerTransport, evalCache);
/** Reviews and what-if verdicts use several engines, and leave cores free for the page itself. */
export const pool = new EnginePool(
  () => new Engine(workerTransport, evalCache),
  () => {
    const cores = navigator.hardwareConcurrency || 2;
    const mode = useApp.getState().settings.performance;
    if (mode === 'saver') return 1;
    return mode === 'high' ? Math.min(6, cores - 2) : Math.min(3, Math.floor(cores / 2));
  },
);
export const perf = () => PERFORMANCE[useApp.getState().settings.performance];

export interface QueueItem {
  gameId: string;
  preset: AnalysisPreset;
}

interface QueueState {
  items: QueueItem[];
  current: QueueItem | null;
  done: number;
  total: number;
  scores: Score[];
  paused: boolean;
  error: string | null;
  add(items: QueueItem[], front?: boolean): void;
  pause(): void;
  resume(): void;
  cancel(gameId?: string): void;
  restore(): Promise<void>;
}

let controller: AbortController | null = null;
let resumeWaiters: (() => void)[] = [];
let running = false;

const persist = () => {
  const { items, current, paused } = useQueue.getState();
  void db.kv.put({ key: 'queue', value: { items: current ? [current, ...items] : items, paused } });
};

async function gate() {
  // Hidden tabs get a breather between positions so other work stays smooth.
  if (document.hidden) await new Promise((r) => setTimeout(r, 150));
  while (useQueue.getState().paused) await new Promise<void>((r) => resumeWaiters.push(r));
}

async function run() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      await gate();
      const [next, ...rest] = useQueue.getState().items;
      if (!next) break;
      useQueue.setState({ items: rest, current: next, done: 0, total: 0, scores: [], error: null });
      const game = await db.games.get(next.gameId);
      const ctl = (controller = new AbortController());
      if (game && game.moves.length) {
        try {
          pool.setHash(perf().hash);
          const width = pool.size;
          const analysis = await analyzeGame(game, pool, await loadOpenings(), {
            preset: next.preset,
            // With one engine the full budget would take too long.
            scale: perf().scale * (width > 1 ? 1 : 0.5),
            width,
            signal: ctl.signal,
            priority: 4,
            gate,
            onProgress: (done, total, scores) => useQueue.setState({ done, total, scores }),
          });
          await saveAnalysis(game, analysis);
        } catch (e) {
          if (!isAbort(e)) {
            useQueue.setState({
              error: e instanceof Error ? e.message : 'Analysis failed.',
              paused: true,
              items: [next, ...useQueue.getState().items],
            });
          }
        }
      }
      useQueue.setState({ current: null, scores: [] });
      persist();
    }
  } finally {
    pool.trim();
    running = false;
  }
}

export const useQueue = create<QueueState>((set, get) => ({
  items: [],
  current: null,
  done: 0,
  total: 0,
  scores: [],
  paused: false,
  error: null,
  add(items, front = false) {
    const { items: old, current } = get();
    const fresh = items.filter((i) => !(current?.gameId === i.gameId && current.preset === i.preset));
    const ids = new Set(fresh.map((i) => i.gameId));
    const kept = old.filter((i) => !ids.has(i.gameId));
    set({ items: front ? [...fresh, ...kept] : [...kept, ...fresh], error: null });
    if (front && get().paused) get().resume();
    persist();
    void run();
  },
  pause() {
    set({ paused: true });
    persist();
  },
  resume() {
    set({ paused: false, error: null });
    resumeWaiters.forEach((r) => r());
    resumeWaiters = [];
    persist();
    void run();
  },
  cancel(gameId) {
    const { current, items } = get();
    if (!gameId || current?.gameId === gameId) controller?.abort();
    set({ items: gameId ? items.filter((i) => i.gameId !== gameId) : [], paused: false });
    resumeWaiters.forEach((r) => r());
    resumeWaiters = [];
    persist();
  },
  async restore() {
    const saved = (await db.kv.get('queue'))?.value as { items: QueueItem[]; paused: boolean } | undefined;
    if (!saved?.items.length || get().items.length) return;
    set({ items: saved.items, paused: saved.paused });
    void run();
  },
}));

/** Queues unanalysed (or outdated) games, newest first. */
export async function analyzePending(profileId: string, limit = 20): Promise<number> {
  const games = await db.games
    .where('[profileId+playedAt]')
    .between([profileId, 0], [profileId, Infinity])
    .reverse()
    .toArray();
  const pending = games
    .filter((g) => (g.analyzedVersion ?? 0) < ANALYSIS_VERSION && g.moves.length > 1)
    .slice(0, limit);
  // A refresh never replaces a deeper analysis with a shallower one.
  const old = await db.analyses.bulkGet(pending.map((g) => g.id));
  useQueue.getState().add(pending.map((g, i) => ({ gameId: g.id, preset: old[i]?.preset ?? 'quick' })));
  return pending.length;
}
