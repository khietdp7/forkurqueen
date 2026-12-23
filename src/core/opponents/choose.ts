import { Chess, type Move } from 'chess.js';
import type { Color, OpponentProfile } from '@/types';
import { createRng } from '@/utils/rng';
import {
  attacksFrom,
  fileOf,
  kingSquare,
  other,
  parseBoard,
  PIECE_VALUE,
  rankOf,
  see,
  seeCapture,
  toIndex,
} from '../chess/board';
import { phaseOf, uciOf } from '../chess/game';
import type { OpeningBook } from '../chess/openings';
import type { EnginePosition, Evaluator } from '../engine/engine';
import { ARCHETYPES, type Archetype } from './archetypes';
import { limitsFor } from './strength';

export interface OpponentChoice {
  uci: string;
  via: 'book' | 'judgement' | 'lapse' | 'only-move';
  /** 0..1: how hard the decision looked; drives thinking time. */
  effort: number;
}

export interface ChooseInput {
  chess: Chess;
  position: EnginePosition;
  /** SAN history from the standard start, or null when book does not apply. */
  history: string[] | null;
  opponent: OpponentProfile;
  engine: Evaluator;
  book: OpeningBook | null;
  signal?: AbortSignal;
  lapseScale?: number;
}

interface Candidate {
  move: Move;
  uci: string;
  cp: number;
  taste: number;
}

/** Personality: small preferences among moves the player would consider anyway. */
function tasteOf(m: Move, a: Archetype, king: number, side: Color): number {
  const t = a.taste;
  const from = toIndex(m.from);
  const to = toIndex(m.to);
  const dist = (s: number) =>
    Math.max(Math.abs(fileOf(s) - fileOf(king)), Math.abs(rankOf(s) - rankOf(king)));
  const forward = (rankOf(to) - rankOf(from)) * (side === 'w' ? 1 : -1);
  let v = 0;
  if (m.san.includes('+')) v += t.check;
  if (m.captured) v += t.capture;
  if (m.captured && PIECE_VALUE[m.captured] === PIECE_VALUE[m.piece] && m.piece !== 'p') v += t.trade;
  if (m.san.startsWith('O-O')) v += t.castle;
  if (!m.captured && !m.san.includes('+')) v += t.quiet;
  if (m.piece !== 'k' && dist(to) < dist(from)) v += t.towardKing;
  if (m.piece === 'p') v += t.pawnPush;
  if (m.piece !== 'p' && forward < 0) v += t.retreat;
  return v;
}

/**
 * How a move looks at a glance: what it takes, whether it drops the moved piece on the spot,
 * whether it develops. It misses pins, distant attackers and everything two moves deep,
 * which is what makes the resulting mistakes look human.
 */
function surfaceValue(m: Move, fen: string, elo: number, roll: number): number {
  const board = parseBoard(fen);
  const from = toIndex(m.from);
  const to = toIndex(m.to);
  let v = 0;
  if (m.captured)
    v += 60 + 70 * Math.max(-2, Math.min(4, PIECE_VALUE[m.captured] - PIECE_VALUE[m.piece] * 0.5));
  if (m.promotion) v += 500;
  if (m.san.includes('+')) v += 45;
  if (m.san.startsWith('O-O')) v += 70;
  const homeRank = m.color === 'w' ? 0 : 7;
  if ((m.piece === 'n' || m.piece === 'b') && rankOf(from) === homeRank) v += 45;
  const centre = (s: number) => 3.5 - Math.max(Math.abs(fileOf(s) - 3.5), Math.abs(rankOf(s) - 3.5));
  v += (centre(to) - centre(from)) * (m.piece === 'k' ? -12 : 10);
  // Most players notice that a piece can simply be taken; the weakest often do not.
  const notices = roll < Math.min(0.97, 0.46 + elo / 2600);
  if (notices) {
    const loss = -seeCapture(board, from, to);
    if (loss > 0) v -= 90 * loss;
    const enemy = other(m.color);
    const wasAttacked = see(board, from, enemy);
    if (wasAttacked > 0 && loss <= 0) v += 55 * Math.min(wasAttacked, 5);
  }
  const after = parseBoard(m.after);
  const targets = attacksFrom(after, to).filter((s) => after[s]?.color === other(m.color));
  v += Math.min(3, targets.length) * 12;
  return v;
}

function bookMove(
  x: ChooseInput,
  a: Archetype,
  plies: number,
  rng: ReturnType<typeof createRng>,
): string | null {
  if (!x.book || !x.history || x.history.length >= plies + a.bookBonus) return null;
  const node = x.book.node(x.history);
  if (!node || !node.children.size) return null;
  const legal = x.chess.moves({ verbose: true });
  const options = [...node.children.entries()].flatMap(([san, child]) => {
    const m = legal.find((l) => l.san === san);
    if (!m) return [];
    const gambit = child.line?.name.includes('Gambit') ? a.gambit : 1;
    // Named-line count stands in for popularity; the exponent keeps sidelines alive.
    return [{ m, w: Math.pow(child.count, 1.25) * gambit }];
  });
  const max = Math.max(...options.map((o) => o.w), 0);
  const usable = options.filter((o) => o.w >= max * 0.04);
  return usable.length ? uciOf(rng.weighted(usable, (o) => o.w).m) : null;
}

const piecesLeft = (fen: string, side: Color) =>
  parseBoard(fen).reduce(
    (t, p) => t + (p && p.color === side && !'pk'.includes(p.type) ? PIECE_VALUE[p.type] : 0),
    0,
  );

/** The textbook recipe against a bare king: take its squares away and bring your own king closer. */
function squeeze(m: Move): number {
  const c = new Chess(m.after);
  const b = parseBoard(m.after);
  const [mine, theirs] = [kingSquare(b, m.color), kingSquare(b, other(m.color))];
  const edge = Math.max(Math.abs(fileOf(theirs) - 3.5), Math.abs(rankOf(theirs) - 3.5));
  const apart = Math.max(Math.abs(fileOf(mine) - fileOf(theirs)), Math.abs(rankOf(mine) - rankOf(theirs)));
  return edge * 12 - c.moves().length * 14 - apart * 12;
}

/** Layered human-like move choice; deterministic for a given opponent seed and position. */
export async function chooseMove(x: ChooseInput): Promise<OpponentChoice> {
  const { chess, opponent } = x;
  const fen = chess.fen();
  const side = chess.turn();
  const ply = chess.moveNumber() * 2 + (side === 'b' ? 1 : 0);
  const rng = createRng((opponent.seed ^ Math.imul(ply + 1, 2654435761)) >>> 0);
  const arch = ARCHETYPES[opponent.archetype];
  const lim = limitsFor(opponent.elo);

  const legal = chess.moves({ verbose: true });
  if (legal.length === 1) return { uci: uciOf(legal[0]!), via: 'only-move', effort: 0 };
  const fromBook = bookMove(x, arch, lim.bookPlies, rng);
  if (fromBook) return { uci: fromBook, via: 'book', effort: 0.05 };

  const wide = opponent.elo < 1700 ? 40 : 16;
  const evaluation = await x.engine.evaluate(x.position, {
    nodes: lim.nodes,
    multipv: Math.min(legal.length, wide),
    signal: x.signal,
    priority: 0,
  });
  const king = kingSquare(parseBoard(fen), other(side));
  const byUci = new Map(legal.map((m) => [uciOf(m), m]));
  const candidates: Candidate[] = evaluation.lines.flatMap((l) => {
    const move = byUci.get(l.moves[0] ?? '');
    if (!move) return [];
    const s = l.score;
    const white = s.kind === 'mate' ? (s.winner === 'w' ? 1 : -1) * (2000 - s.moves * 20) : s.cp;
    return [
      {
        move,
        uci: uciOf(move),
        cp: Math.max(-2000, Math.min(2000, side === 'w' ? white : -white)),
        taste: tasteOf(move, arch, king, side),
      },
    ];
  });
  if (!candidates.length) return { uci: uciOf(rng.pick(legal)), via: 'judgement', effort: 0.3 };
  const best = Math.max(...candidates.map((c) => c.cp));
  const close = candidates.filter((c) => best - c.cp < 60).length;
  const effort = Math.min(
    1,
    0.25 + close * 0.06 + (chess.inCheck() ? 0.1 : 0) + Math.min(0.3, legal.length / 130),
  );

  const endgame = phaseOf(fen, 99) === 'endgame';
  // Mopping up against a nearly bare king is taught early; without this, won endings never finish.
  const mopUp = best >= 500 && piecesLeft(fen, other(side)) <= 3;
  const technique = mopUp ? Math.max(0.12, Math.min(1, 1 - (opponent.elo - 500) / 700)) : 1;
  const lapse = lim.lapse * (endgame ? arch.endgameLapse : 1) * technique * (x.lapseScale ?? 1);
  // Mate in one is hard to miss: check for it before anything can lapse.
  const mate = candidates.find((c) => c.move.san.endsWith('#'));
  if (mate && rng.next() > lapse * 0.6) return { uci: mate.uci, via: 'judgement', effort: 0.1 };

  if (rng.next() < lapse) {
    const scored = legal.map((m) => ({
      uci: uciOf(m),
      v:
        surfaceValue(m, fen, opponent.elo, rng.next()) +
        tasteOf(m, arch, king, side) +
        rng.gauss() * (45 + Math.max(0, 900 - opponent.elo) * 0.2),
    }));
    scored.sort((a, b) => b.v - a.v);
    return { uci: scored[0]!.uci, via: 'lapse', effort: effort * 0.5 };
  }

  // Positions far from equal are judged more coarsely, by people as well.
  const spread = lim.noise * technique * (1 + (mopUp ? 0 : Math.min(1.5, Math.abs(best) / 700)));
  const tasteScale = Math.max(0.35, Math.min(1.2, lim.noise / 80));
  const pool = candidates.filter((c) => best - c.cp <= lim.maxConcession + (Math.abs(best) > 700 ? 150 : 0));
  // Repeating a won position is noticed, unlike most mistakes.
  const winning = best > 200 && opponent.elo >= 600;
  const throwsWin = (c: Candidate) => {
    chess.move(c.move.san);
    const drawn = chess.isThreefoldRepetition();
    chess.undo();
    return drawn;
  };
  let pick = pool[0]!;
  let top = -Infinity;
  for (const c of pool) {
    if (winning && throwsWin(c)) continue;
    // Noise grows with how much there is to see: clear wins are noticed more reliably than nuances.
    const guide = mopUp ? squeeze(c.move) * (1.1 - technique) : 0;
    const v = c.cp + (guide || c.taste * tasteScale) + rng.gauss() * spread * 0.6;
    if (v > top) {
      top = v;
      pick = c;
    }
  }
  return { uci: pick.uci, via: 'judgement', effort };
}

/** Human-looking delay. Never exceeds a small share of the remaining clock. */
export function thinkTimeMs(
  effort: number,
  remainingMs: number | null,
  baseMs: number | null,
  roll: number,
): number {
  const typical = baseMs === null ? 2200 : Math.min(9000, baseMs / 55);
  const t = typical * (0.25 + effort * 1.5) * (0.6 + roll * 0.9);
  const cap = remainingMs === null ? 6000 : remainingMs * 0.06;
  return Math.round(Math.max(250, Math.min(t, cap)));
}
