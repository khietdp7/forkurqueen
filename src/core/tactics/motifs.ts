import { Chess } from 'chess.js';
import type { Color, TacticalEvent } from '@/types';
import {
  attackersOf,
  attacksFrom,
  type Board,
  fileOf,
  hangingPieces,
  inCheck,
  isPin,
  isSkewer,
  kingSquare,
  lineRelations,
  other,
  parseBoard,
  PIECE_NAME,
  PIECE_VALUE,
  rankOf,
  see,
  toIndex,
  toName,
  turnOf,
} from '../chess/board';
import { playUci } from '../chess/game';

const label = (b: Board, s: number) => `${PIECE_NAME[b[s]!.type]} on ${toName(s)}`;

/** Can the opponent profitably remove the piece on `s`? */
const isLoose = (b: Board, s: number, owner: Color) => see(b, s, other(owner)) > 0;

function mateEvent(chess: Chess, board: Board, uci: string, mover: Color): TacticalEvent {
  const k = kingSquare(board, other(mover));
  const to = toIndex(uci.slice(2, 4));
  const homeRank = mover === 'w' ? 7 : 0;
  const t = board[to]!.type;
  const front = attacksFrom(board, k).filter((s) => rankOf(s) === (mover === 'w' ? 6 : 1));
  const backRank =
    rankOf(k) === homeRank &&
    rankOf(to) === homeRank &&
    (t === 'r' || t === 'q') &&
    front.filter((s) => board[s]?.color === other(mover)).length >= 2;
  return {
    motif: backRank ? 'back-rank' : 'mate',
    side: mover,
    move: uci,
    squares: [toName(to), toName(k)],
    pieces: [label(board, to), label(board, k)],
    confidence: 'verified',
    detection: chess.isCheckmate() ? 'rules: checkmate on the board' : '',
  };
}

/** Squares the piece on `s` could go to without being won by exchange. */
function hasSafeSquare(fen: string, s: number): boolean {
  const c = new Chess(fen);
  const from = toName(s);
  const p = c.get(from as never);
  if (!p) return true;
  return c.moves({ square: from as never, verbose: true }).some((m) => {
    const b = parseBoard(m.after);
    const captured = m.captured ? PIECE_VALUE[m.captured] : 0;
    return see(b, toIndex(m.to), other(p.color)) <= captured;
  });
}

/**
 * Motifs created by playing `uci` in `fen`. Purely geometric plus exchange evaluation;
 * the pipeline upgrades an event to "verified" when the engine line confirms the gain.
 */
export function detectMotifs(fen: string, uci: string): TacticalEvent[] {
  const chess = new Chess(fen);
  const before = parseBoard(fen);
  const mover = turnOf(fen);
  const enemy = other(mover);
  const move = playUci(chess, uci);
  if (!move) return [];
  const afterFen = chess.fen();
  const board = parseBoard(afterFen);
  if (chess.isCheckmate()) return [mateEvent(chess, board, uci, mover)];

  const from = toIndex(move.from);
  const to = toIndex(move.to);
  const events: TacticalEvent[] = [];
  const add = (motif: TacticalEvent['motif'], squares: number[], detection: string) =>
    events.push({
      motif,
      side: mover,
      move: uci,
      squares: squares.map(toName),
      pieces: squares.filter((s) => board[s]).map((s) => label(board, s)),
      confidence: 'geometric',
      detection,
    });

  // Free capture: the captured piece was winnable by exchange.
  if (move.captured) {
    const target = move.isEnPassant() ? -1 : to;
    if (target >= 0) {
      const lost = see(board, to, enemy);
      const net = PIECE_VALUE[before[target]!.type] - lost;
      if (net > 0) add('hanging', [to], `exchange on ${toName(to)} nets ${net}`);
    }
  }
  if (move.promotion && !isLoose(board, to, mover)) add('promotion', [to], 'safe promotion');

  // Fork: one safe piece attacks two targets that each lose material.
  const moverSafe = !isLoose(board, to, mover);
  if (moverSafe) {
    const own = PIECE_VALUE[board[to]!.type];
    const targets = attacksFrom(board, to).filter((s) => {
      const p = board[s];
      if (!p || p.color !== enemy) return false;
      if (p.type === 'k') return true;
      if (p.type === 'p') return false;
      return PIECE_VALUE[p.type] > own || see(board, s, mover) > 0;
    });
    if (targets.length >= 2) {
      targets.sort((a, b) => PIECE_VALUE[board[b]!.type] - PIECE_VALUE[board[a]!.type]);
      add(
        'fork',
        [to, ...targets],
        `${PIECE_NAME[board[to]!.type]} attacks ${targets.length} vulnerable targets`,
      );
    }
  }

  // Pins and skewers that did not exist before the move.
  const key = (b: Board, r: { attacker: number; front: number; back: number }) =>
    `${b[r.attacker]!.type}${r.front}-${r.back}`;
  const known = new Set(lineRelations(before, mover).map((r) => key(before, r)));
  for (const r of lineRelations(board, mover)) {
    if (known.has(key(board, r)) || isLoose(board, r.attacker, mover)) continue;
    const back = board[r.back]!;
    if (isPin(board, r) && PIECE_VALUE[back.type] > PIECE_VALUE[board[r.attacker]!.type])
      add('pin', [r.attacker, r.front, r.back], 'line piece, enemy piece, more valuable piece behind');
    else if (isSkewer(board, r) && back.type !== 'p' && see(moveAway(board, r.front), r.back, mover) > 0)
      add('skewer', [r.attacker, r.front, r.back], 'more valuable piece in front, winnable piece behind');
  }

  // Discovered attack: a different line piece now hits something it can win.
  for (let s = 0; s < 64; s++) {
    const p = board[s];
    if (!p || p.color !== mover || s === to || !'brq'.includes(p.type)) continue;
    const old = new Set(attacksFrom(before, s));
    const fresh = attacksFrom(board, s).filter((x) => {
      const t = board[x];
      return (
        t?.color === enemy && !old.has(x) && (t.type === 'k' || (t.type !== 'p' && see(board, x, mover) > 0))
      );
    });
    if (fresh.length && before[s]?.type === p.type)
      add('discovered', [s, ...fresh], `line opened from ${toName(from)}`);
  }

  // Trapped piece: newly winnable and with nowhere safe to go (enemy to move).
  if (!inCheck(board, enemy)) {
    const was = new Set(hangingPieces(before, enemy).map((h) => h.square));
    for (const h of hangingPieces(board, enemy)) {
      if (was.has(h.square) || PIECE_VALUE[h.piece.type] < 3) continue;
      if (!hasSafeSquare(afterFen, h.square)) add('trapped', [h.square], 'attacked with no safe square');
    }
  }

  // Removing the defender: capture leaves another piece winnable that was not before.
  if (move.captured && !move.isEnPassant()) {
    const guarded = attacksFrom(before, to).filter(
      (s) => before[s]?.color === enemy && before[s]!.type !== 'k',
    );
    for (const s of guarded) {
      if (
        board[s] &&
        see(before, s, mover) === 0 &&
        see(board, s, mover) > 0 &&
        attackersOf(board, s, mover).some((a) => a !== to)
      )
        add('removed-defender', [to, s], `the piece on ${toName(to)} was guarding ${toName(s)}`);
    }
  }
  return events;
}

function moveAway(b: Board, s: number): Board {
  const n = b.slice();
  n[s] = null;
  return n;
}

export interface Threat {
  kind: 'mate' | 'capture';
  square: string;
  move?: string;
  piece: string;
  gain: number;
}

/** What `color` stands to lose if they ignore the position: mate in one, or winnable pieces. */
export function threatsAgainst(fen: string, color: Color): Threat[] {
  const board = parseBoard(fen);
  const threats: Threat[] = [];
  const enemy = other(color);
  if (inCheck(board, color)) return threats; // a forced reply, not a threat to notice
  const parts = fen.split(' ');
  parts[1] = enemy;
  parts[3] = '-';
  try {
    const c = new Chess(parts.join(' '));
    for (const m of c.moves({ verbose: true })) {
      if (m.san.endsWith('#')) {
        threats.push({
          kind: 'mate',
          square: m.to,
          move: m.from + m.to + (m.promotion ?? ''),
          piece: 'king',
          gain: 100,
        });
        break;
      }
    }
  } catch {
    // Null move not representable (side not to move already in check); captures below still hold.
  }
  for (const h of hangingPieces(board, color))
    threats.push({
      kind: 'capture',
      square: toName(h.square),
      piece: PIECE_NAME[h.piece.type],
      gain: h.gain,
    });
  return threats;
}

/** King safety facts, used only for descriptive notes. */
export function pawnShield(board: Board, color: Color): number {
  const k = kingSquare(board, color);
  if (k < 0) return 0;
  const d = color === 'w' ? 1 : -1;
  let n = 0;
  for (const df of [-1, 0, 1])
    for (const dr of [1, 2]) {
      const f = fileOf(k) + df;
      const r = rankOf(k) + dr * d;
      if (f < 0 || f > 7 || r < 0 || r > 7) continue;
      const p = board[r * 8 + f];
      if (p?.type === 'p' && p.color === color) {
        n++;
        break;
      }
    }
  return n;
}
