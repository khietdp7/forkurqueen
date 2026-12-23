import type { Color, Game, RepertoireLine, SkillOpportunity } from '@/types';
import { epd } from '../chess/epd';
import { fenBefore, resultFor } from '../chess/game';

export interface Tally {
  games: number;
  wins: number;
  draws: number;
  losses: number;
}
const empty = (): Tally => ({ games: 0, wins: 0, draws: 0, losses: 0 });
const count = (t: Tally, g: Game) => {
  const r = resultFor(g);
  if (!r) return;
  t.games++;
  t[r === 'win' ? 'wins' : r === 'loss' ? 'losses' : 'draws']++;
};
export const scoreOf = (t: Tally) => (t.games ? (t.wins + t.draws / 2) / t.games : 0);
export const usable = (g: Game) => !!g.playerColor && g.source !== 'scenario' && g.moves.length >= 4;

/** What happened in the player's own games from this exact position, whatever the move order was. */
export function resultsAt(games: Game[], fen: string): { total: Tally; next: Map<string, Tally> } {
  const key = epd(fen);
  const total = empty();
  const next = new Map<string, Tally>();
  for (const g of games.filter(usable)) {
    const last = Math.min(g.moves.length, 40);
    for (let ply = 0; ply <= last; ply++) {
      if (epd(ply ? g.moves[ply - 1]!.fenAfter : g.initialFen) !== key) continue;
      count(total, g);
      const m = g.moves[ply];
      if (m) {
        if (!next.has(m.san)) next.set(m.san, empty());
        count(next.get(m.san)!, g);
      }
      break;
    }
  }
  return { total, next };
}

export interface Checkup {
  family: string;
  color: Color;
  tally: Tally;
  /** The opening mistake that cost the most across these games, grouped by position and move. */
  problem?: {
    fen: string;
    san: string;
    uci: string;
    times: number;
    cost: number;
    gameId: string;
    ply: number;
  };
  lastPlayed: number;
}

/** Opening Doctor: groups games by opening family and colour and names the costliest repeated slip. */
export function checkup(games: Game[], opps: SkillOpportunity[]): Checkup[] {
  const slips = new Map<string, SkillOpportunity[]>();
  for (const o of opps)
    if (o.skill === 'opening' && !o.success) slips.set(o.gameId, [...(slips.get(o.gameId) ?? []), o]);
  const groups = new Map<string, Checkup & { found: Map<string, NonNullable<Checkup['problem']>> }>();
  for (const g of games.filter(usable)) {
    if (!g.opening) continue;
    const family = g.opening.name.split(':')[0]!;
    const key = `${family}|${g.playerColor}`;
    if (!groups.has(key))
      groups.set(key, { family, color: g.playerColor!, tally: empty(), lastPlayed: 0, found: new Map() });
    const c = groups.get(key)!;
    count(c.tally, g);
    c.lastPlayed = Math.max(c.lastPlayed, g.playedAt);
    for (const o of slips.get(g.id) ?? []) {
      const m = g.moves[o.ply - 1];
      if (!m) continue;
      const fen = fenBefore(g, o.ply);
      const id = `${epd(fen)}|${m.uci}`;
      const p = c.found.get(id) ?? {
        fen,
        san: m.san,
        uci: m.uci,
        times: 0,
        cost: 0,
        gameId: g.id,
        ply: o.ply,
      };
      c.found.set(id, { ...p, times: p.times + 1, cost: p.cost + o.cost });
    }
  }
  return [...groups.values()]
    .map(({ found, ...c }) => ({ ...c, problem: [...found.values()].sort((a, b) => b.cost - a.cost)[0] }))
    .sort((a, b) => b.tally.games - a.tally.games || (b.problem?.cost ?? 0) - (a.problem?.cost ?? 0));
}

/** Where a game first left the prepared lines, and who left. Null when no line shares the first move. */
export function firstDeparture(
  g: Game,
  lines: RepertoireLine[],
): {
  line: RepertoireLine;
  ply: number;
  by: 'you' | 'opponent' | 'end';
  expected?: string;
  played?: string;
} | null {
  if (!g.playerColor) return null;
  let best: { line: RepertoireLine; ply: number } | null = null;
  for (const line of lines.filter((l) => l.color === g.playerColor)) {
    let n = 0;
    while (n < line.moves.length && g.moves[n]?.san === line.moves[n]) n++;
    if (n && (!best || n > best.ply)) best = { line, ply: n };
  }
  if (!best) return null;
  const { line, ply } = best;
  if (ply >= line.moves.length || !g.moves[ply]) return { line, ply, by: 'end' };
  const mover: Color = ply % 2 ? 'b' : 'w';
  return {
    line,
    ply,
    by: mover === g.playerColor ? 'you' : 'opponent',
    expected: line.moves[ply],
    played: g.moves[ply]!.san,
  };
}
