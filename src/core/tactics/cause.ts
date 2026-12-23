import { Chess } from 'chess.js';
import type { Color, MoveCause, Score, TacticalEvent } from '@/types';
import {
  hangingPieces,
  material,
  other,
  parseBoard,
  see,
  seeCapture,
  toIndex,
  toName,
  turnOf,
} from '../chess/board';
import { lineToSan, playUci } from '../chess/game';
import { mateFor } from '../engine/score';
import { detectMotifs } from './motifs';

/**
 * Net material (pawns) for the side to move in `fen` when `line` is played.
 * Stops at a quiet point; an exchange cut off mid-way is settled with SEE.
 */
export function lineMaterial(fen: string, line: string[], maxPlies = 8): number {
  const side = turnOf(fen);
  const c = new Chess(fen);
  const start = material(parseBoard(fen));
  const net = (f: string) => {
    const m = material(parseBoard(f));
    return m[side] - start[side] - (m[other(side)] - start[other(side)]);
  };
  let settled = 0;
  let last = '';
  let lastCapture = false;
  for (let i = 0; i < Math.min(line.length, maxPlies); i++) {
    const m = playUci(c, line[i]!);
    if (!m) break;
    lastCapture = !!m.captured || !!m.promotion;
    last = m.to;
    if (!lastCapture) settled = net(c.fen());
  }
  if (lastCapture) {
    const b = parseBoard(c.fen());
    const toMove = turnOf(c.fen());
    const pending = see(b, toIndex(last), toMove);
    settled = net(c.fen()) + (toMove === side ? pending : -pending);
  }
  return settled;
}

export interface CauseInput {
  fen: string;
  played: string;
  bestLine: string[];
  /** Engine line after the played move, opponent to move. */
  replyLine: string[];
  scoreBefore: Score;
  scoreAfter: Score;
}

const upgrade = (e: TacticalEvent | undefined, ok: boolean): TacticalEvent | undefined =>
  e && ok ? { ...e, confidence: 'verified' } : e;

/** Strongest motif of the first move in a line, verified against the material the line wins. */
export function leadMotif(fen: string, line: string[]): TacticalEvent | undefined {
  if (!line[0]) return undefined;
  const events = detectMotifs(fen, line[0]);
  const order = [
    'mate',
    'back-rank',
    'fork',
    'skewer',
    'removed-defender',
    'discovered',
    'trapped',
    'pin',
    'promotion',
    'hanging',
  ];
  events.sort((a, b) => order.indexOf(a.motif) - order.indexOf(b.motif));
  const hanging = events.find((e) => e.motif === 'hanging');
  const gain = lineMaterial(fen, line);
  // Winning a free piece outright is the clearer lesson than a side effect of the capture.
  const pick = hanging && !['mate', 'back-rank', 'fork'].includes(events[0]!.motif) ? hanging : events[0];
  return upgrade(pick, gain >= 1 || pick?.motif === 'mate' || pick?.motif === 'back-rank');
}

/** Finds the most concrete, checkable reason a move lost ground. Falls back to `unclear`. */
export function findCause(x: CauseInput): MoveCause {
  const mover: Color = turnOf(x.fen);
  const c = new Chess(x.fen);
  const m = playUci(c, x.played)!;
  const after = c.fen();
  const reply = lineToSan(after, x.replyLine, 7);
  const best = lineToSan(x.fen, x.bestLine, 7);

  const mated = mateFor(x.scoreAfter, other(mover));
  if (mated !== null && mateFor(x.scoreBefore, other(mover)) === null) {
    const first = detectMotifs(after, x.replyLine[0] ?? '')[0];
    return {
      kind: 'allowed-mate',
      motif: first?.motif === 'back-rank' ? 'back-rank' : 'mate',
      squares: x.replyLine[0] ? [x.replyLine[0].slice(0, 2), x.replyLine[0].slice(2, 4)] : [],
      line: reply,
      mateIn: mated,
    };
  }
  const missedMate = mateFor(x.scoreBefore, mover);
  if (missedMate !== null && mateFor(x.scoreAfter, mover) === null)
    return {
      kind: 'missed-mate',
      motif: 'mate',
      squares: x.bestLine[0] ? [x.bestLine[0].slice(0, 2), x.bestLine[0].slice(2, 4)] : [],
      line: best,
      mateIn: missedMate,
    };

  const board = parseBoard(x.fen);
  const afterBoard = parseBoard(after);
  const playedNet = lineMaterial(x.fen, [x.played, ...x.replyLine]);
  const bestNet = lineMaterial(x.fen, x.bestLine);
  const swing = bestNet - playedNet;
  const r = x.replyLine[0];

  // Putting a safe piece where it can simply be taken needs no comparison with the better line, which may
  // be cut off mid-exchange. The engine may also take it a move later, so look at the capture itself.
  const safeBefore = !hangingPieces(board, mover).some((h) => h.square === toIndex(m.from));
  if (playedNet <= -1 && !m.captured && safeBefore) {
    const square = toIndex(m.to);
    const wins = c
      .moves({ verbose: true })
      .filter((o) => o.to === m.to && o.captured)
      .map((o) => ({ o, gain: seeCapture(afterBoard, toIndex(o.from), square) }))
      .sort((p, q) => q.gain - p.gain);
    const taken = wins.find((w) => w.o.from + w.o.to === r?.slice(0, 4)) ?? wins[0];
    const immediate = taken && taken.o.from + taken.o.to === r?.slice(0, 4);
    if (taken && taken.gain >= (immediate ? 1 : 3))
      return {
        kind: 'moved-into-capture',
        motif: 'hanging',
        squares: [m.to, taken.o.from],
        piece: afterBoard[square]!.type,
        material: immediate ? -playedNet : taken.gain,
        line: immediate ? reply : [taken.o.san],
      };
  }
  if (playedNet <= -1 && swing >= 1 && r) {
    const to = toIndex(r.slice(2, 4));
    const victim = afterBoard[to];
    const lost = -playedNet;
    if (victim && victim.color === mover) {
      const base = { squares: [toName(to), r.slice(0, 2)], piece: victim.type, material: lost, line: reply };
      if (toName(to) === m.to)
        return { kind: m.captured ? 'bad-trade' : 'moved-into-capture', motif: 'hanging', ...base };
      const already = hangingPieces(board, mover).some((h) => h.square === to);
      return { kind: already ? 'ignored-threat' : 'left-hanging', motif: 'hanging', ...base };
    }
    const lead = leadMotif(after, x.replyLine);
    if (lead)
      return {
        kind: 'allowed-tactic',
        motif: lead.motif,
        squares: lead.squares,
        material: lost,
        line: reply,
      };
  }
  if (bestNet >= 1 && swing >= 1) {
    const lead = leadMotif(x.fen, x.bestLine);
    if (lead)
      return {
        kind: 'missed-win',
        motif: lead.motif,
        squares: lead.squares,
        piece: lead.motif === 'hanging' ? board[toIndex(x.bestLine[0]!.slice(2, 4))]?.type : undefined,
        material: bestNet,
        line: best,
      };
  }
  return { kind: 'unclear', squares: [], line: reply.length ? reply : best };
}
