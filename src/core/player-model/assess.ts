import type { SkillId, SkillOpportunity, TimeClass } from '@/types';
import { ANALYSIS_VERSION } from '../classification/classify';
import { SKILL_IDS, sourceWeight } from './evidence';

export type Perspective = 'form' | 'established' | 'lifetime' | 'competitive' | 'sparring';

export const PERSPECTIVES: Record<Perspective, { name: string; halfLifeDays: number | null; note: string }> =
  {
    form: { name: 'Current form', halfLifeDays: 14, note: 'Weighs the last two weeks most heavily.' },
    established: {
      name: 'Established',
      halfLifeDays: 90,
      note: 'Evidence loses half its weight every 90 days.',
    },
    lifetime: { name: 'Lifetime', halfLifeDays: null, note: 'Every game counts the same, however old.' },
    competitive: { name: 'Competitive only', halfLifeDays: 90, note: 'Imported games only.' },
    sparring: {
      name: 'Sparring only',
      halfLifeDays: 90,
      note: 'Unassisted games against generated opponents.',
    },
  };

export type Confidence = 'insufficient' | 'low' | 'medium' | 'high';

export interface SkillAssessment {
  skill: SkillId;
  opportunities: number;
  successes: number;
  games: number;
  /** Evidence after source weights, recency and same-game clustering. */
  effectiveN: number;
  /** Smoothed success rate and 90% interval. */
  rate: number;
  low: number;
  high: number;
  confidence: Confidence;
  /** Expected points lost per game through this skill. */
  costPerGame: number;
  trend: 'up' | 'down' | 'steady' | null;
  sources: Partial<Record<'competitive' | 'sparring' | 'assisted', number>>;
  examples: { gameId: string; ply: number; cost: number }[];
  updatedAt: number;
  version: number;
}

const PRIOR = { mean: 0.7, strength: 4 };
/** Assumed correlation between chances from the same game. */
const RHO = 0.1;
const Z90 = 1.645;
const DAY = 86_400_000;

function wilson(p: number, n: number): [number, number] {
  const z2 = Z90 * Z90;
  const d = 1 + z2 / n;
  const mid = (p + z2 / (2 * n)) / d;
  const half = (Z90 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / d;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

/** Shrinks n for clustering: 40 chances in one game say less than 40 chances in 20 games. */
function effective(items: { gameId: string; w: number }[]): number {
  const total = items.reduce((s, i) => s + i.w, 0);
  const games = new Set(items.map((i) => i.gameId)).size;
  if (!games) return 0;
  const perGame = items.length / games;
  return total / (1 + (perGame - 1) * RHO);
}

export interface AssessOptions {
  perspective?: Perspective;
  timeClass?: TimeClass;
  now?: number;
}

export function filterEvidence(all: SkillOpportunity[], o: AssessOptions = {}): SkillOpportunity[] {
  const seen = new Set<string>();
  return all.filter((x) => {
    if (seen.has(x.id)) return false;
    seen.add(x.id);
    if (o.timeClass && x.timeClass !== o.timeClass) return false;
    const external = x.source === 'chesscom' || x.source === 'pgn';
    if (o.perspective === 'competitive') return external;
    if (o.perspective === 'sparring') return !external && !x.assisted && x.source !== 'scenario';
    return true;
  });
}

export function assess(all: SkillOpportunity[], opts: AssessOptions = {}): SkillAssessment[] {
  const now = opts.now ?? Date.now();
  const half = PERSPECTIVES[opts.perspective ?? 'established'].halfLifeDays;
  const evidence = filterEvidence(all, opts);
  return SKILL_IDS.map((skill) => {
    const rows = evidence
      .filter((x) => x.skill === skill)
      .map((x) => ({
        ...x,
        w: sourceWeight(x) * (half ? 0.5 ** (Math.max(0, now - x.playedAt) / DAY / half) : 1),
      }));
    const games = new Set(rows.map((r) => r.gameId)).size;
    const total = rows.reduce((s, r) => s + r.w, 0);
    const wins = rows.reduce((s, r) => s + (r.success ? r.w : 0), 0);
    const n = effective(rows);
    const raw = total ? wins / total : PRIOR.mean;
    const rate = (raw * n + PRIOR.mean * PRIOR.strength) / (n + PRIOR.strength);
    const [low, high] = wilson(rate, n + PRIOR.strength);
    const width = high - low;
    const confidence: Confidence =
      games < 3 || n < 6
        ? 'insufficient'
        : width > 0.3
          ? 'low'
          : width > 0.17 || games < 10
            ? 'medium'
            : 'high';
    const gameWeight = new Map<string, number>();
    rows.forEach((r) => gameWeight.set(r.gameId, r.w));
    const gw = [...gameWeight.values()].reduce((a, b) => a + b, 0);
    const sources: SkillAssessment['sources'] = {};
    rows.forEach((r) => {
      const k = r.assisted
        ? 'assisted'
        : r.source === 'chesscom' || r.source === 'pgn'
          ? 'competitive'
          : 'sparring';
      sources[k] = (sources[k] ?? 0) + 1;
    });
    return {
      skill,
      opportunities: rows.length,
      successes: rows.filter((r) => r.success).length,
      games,
      effectiveN: n,
      rate,
      low,
      high,
      confidence,
      costPerGame: gw ? rows.reduce((s, r) => s + r.cost * r.w, 0) / gw : 0,
      trend: trendOf(rows),
      sources,
      examples: rows
        .filter((r) => !r.success)
        .sort((a, b) => b.cost * b.w - a.cost * a.w)
        .slice(0, 5)
        .map(({ gameId, ply, cost }) => ({ gameId, ply, cost })),
      updatedAt: Math.max(0, ...rows.map((r) => r.playedAt)),
      version: ANALYSIS_VERSION,
    };
  });
}

/** Newer half of games against the older half; "steady" unless the gap beats its own noise. */
function trendOf(rows: { gameId: string; playedAt: number; success: boolean }[]): SkillAssessment['trend'] {
  const games = [...new Map(rows.map((r) => [r.gameId, r.playedAt])).entries()].sort((a, b) => a[1] - b[1]);
  if (games.length < 8 || rows.length < 24) return null;
  const recent = new Set(games.slice(Math.floor(games.length / 2)).map((g) => g[0]));
  const part = (inRecent: boolean) => {
    const p = rows.filter((r) => recent.has(r.gameId) === inRecent);
    const rate = p.filter((r) => r.success).length / Math.max(1, p.length);
    return { rate, varr: (rate * (1 - rate) + 0.02) / Math.max(1, p.length / 1.4) };
  };
  const [a, b] = [part(false), part(true)];
  const diff = b.rate - a.rate;
  if (Math.abs(diff) < 1.3 * Math.sqrt(a.varr + b.varr)) return 'steady';
  return diff > 0 ? 'up' : 'down';
}

/** Skills costing the most points per game, only where the evidence is sufficient. */
export const rankWeaknesses = (a: SkillAssessment[]) =>
  a
    .filter((s) => s.confidence !== 'insufficient' && s.costPerGame > 0.01)
    .map((s) => ({ ...s, priority: s.costPerGame * (s.effectiveN / (s.effectiveN + 10)) }))
    .sort((x, y) => y.priority - x.priority);

export const STAGES = [
  { min: 0, name: 'No history yet' },
  { min: 1, name: 'Initial observations' },
  { min: 5, name: 'Preliminary tendencies' },
  { min: 15, name: 'Emerging profile' },
  { min: 30, name: 'Developing profile' },
  { min: 50, name: 'Established history' },
  { min: 100, name: 'Detailed history' },
  { min: 250, name: 'Extensive history' },
];
export const stageFor = (games: number) => STAGES.filter((s) => games >= s.min).at(-1)!;
