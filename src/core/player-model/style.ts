import type { Game } from '@/types';
import { parseBoard, turnOf } from '../chess/board';
import { fenBefore, resultFor } from '../chess/game';

export interface Tendency {
  id: string;
  label: string;
  value: string;
  detail: string;
  games: number;
}

/** Plain counts of what the player does. No population baseline exists offline, so none is implied. */
export function tendencies(games: Game[]): Tendency[] {
  const g = games.filter((x) => x.playerColor && x.moves.length >= 30 && !x.scenarioId);
  if (g.length < 5) return [];
  const per = g.map((x) => {
    const mine = x.moves.filter((_, i) => turnOf(fenBefore(x, i + 1)) === x.playerColor);
    const castle = mine.findIndex((m) => m.san.startsWith('O-O'));
    const queen = mine.findIndex((m) => m.san.startsWith('Q'));
    const at20 = parseBoard(x.moves[Math.min(39, x.moves.length - 1)]!.fenAfter);
    return {
      castle: castle < 0 ? null : castle + 1,
      earlyQueen: queen >= 0 && queen < 5,
      checks: mine.filter((m) => /[+#]/.test(m.san)).length / mine.length,
      captures: mine.filter((m) => m.san.includes('x')).length / mine.length,
      queensOff: x.moves.length >= 40 && !at20.some((p) => p?.type === 'q'),
      long: x.moves.length >= 40,
      length: Math.ceil(x.moves.length / 2),
      res: resultFor(x),
      color: x.playerColor!,
    };
  });
  const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
  const pct = (n: number, d: number) => `${Math.round((100 * n) / Math.max(1, d))}%`;
  const castled = per.filter((p) => p.castle !== null);
  const long = per.filter((p) => p.long);
  const score = (c: 'w' | 'b') => {
    const r = per.filter((p) => p.color === c && p.res);
    return r.length < 3
      ? null
      : pct(
          r.reduce((s, p) => s + (p.res === 'win' ? 1 : p.res === 'draw' ? 0.5 : 0), 0),
          r.length,
        );
  };
  const out: Tendency[] = [
    {
      id: 'castle',
      label: 'You castle in',
      value: pct(castled.length, per.length),
      detail: castled.length
        ? `of games, on move ${Math.round(avg(castled.map((p) => p.castle!)))} on average`
        : 'of games',
      games: per.length,
    },
    {
      id: 'queen',
      label: 'Early queen moves in',
      value: pct(per.filter((p) => p.earlyQueen).length, per.length),
      detail: 'of games, within your first five moves',
      games: per.length,
    },
    {
      id: 'capture',
      label: 'You capture on',
      value: `${Math.round(avg(per.map((p) => p.captures)) * 100)}%`,
      detail: `of moves and give check on ${Math.round(avg(per.map((p) => p.checks)) * 100)}%`,
      games: per.length,
    },
    {
      id: 'length',
      label: 'Your games last',
      value: `${Math.round(avg(per.map((p) => p.length)))} moves`,
      detail: 'on average',
      games: per.length,
    },
  ];
  if (long.length >= 5)
    out.push({
      id: 'queens',
      label: 'Queens are off by move 20 in',
      value: pct(long.filter((p) => p.queensOff).length, long.length),
      detail: 'of your longer games',
      games: long.length,
    });
  const [w, b] = [score('w'), score('b')];
  if (w && b)
    out.push({
      id: 'color',
      label: 'You score',
      value: w,
      detail: `with White and ${b} with Black`,
      games: per.length,
    });
  return out;
}
