import type { Color, PrincipalVariation, Score } from '@/types';

export interface InfoLine {
  depth: number;
  multipv: number;
  score: Score;
  nodes: number;
  pv: string[];
  bound: boolean;
}

/** Parses `info ... score ... pv ...`, normalising the score to White's perspective. */
export function parseInfo(line: string, turn: Color): InfoLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null;
  const t = line.split(/\s+/);
  const num = (key: string) => {
    const i = t.indexOf(key);
    return i < 0 ? null : Number(t[i + 1]);
  };
  const si = t.indexOf('score');
  if (si < 0) return null;
  const value = Number(t[si + 2]);
  const kind = t[si + 1];
  if (!Number.isFinite(value) || (kind !== 'cp' && kind !== 'mate')) return null;
  const sign = turn === 'w' ? 1 : -1;
  const opp: Color = turn === 'w' ? 'b' : 'w';
  const score: Score =
    kind === 'cp'
      ? { kind: 'cp', cp: value === 0 ? 0 : value * sign }
      : { kind: 'mate', moves: Math.abs(value), winner: value > 0 ? turn : opp };
  return {
    depth: num('depth') ?? 0,
    multipv: num('multipv') ?? 1,
    nodes: num('nodes') ?? 0,
    score,
    pv: t.slice(t.indexOf('pv') + 1),
    bound: t.includes('upperbound') || t.includes('lowerbound'),
  };
}

/** Collects info lines into the latest exact value for each MultiPV slot. */
export class InfoCollector {
  private slots = new Map<number, InfoLine>();
  depth = 0;
  nodes = 0;
  constructor(private turn: Color) {}

  add(line: string): boolean {
    const info = parseInfo(line, this.turn);
    if (!info) return false;
    this.nodes = Math.max(this.nodes, info.nodes);
    const prev = this.slots.get(info.multipv);
    if (info.bound && prev) return false;
    this.slots.set(info.multipv, info);
    if (info.multipv === 1) this.depth = info.depth;
    return true;
  }

  lines(): PrincipalVariation[] {
    const seen = new Set<string>();
    return [...this.slots.entries()]
      .sort((a, b) => a[0] - b[0])
      .filter(([, i]) => {
        const first = i.pv[0]!;
        if (seen.has(first)) return false;
        seen.add(first);
        return true;
      })
      .map(([, i]) => ({ score: i.score, moves: i.pv }));
  }
}
