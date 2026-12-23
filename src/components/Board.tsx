import { Chess, type Square } from 'chess.js';
import { type KeyboardEvent, type PointerEvent, useMemo, useRef, useState } from 'react';
import { useApp } from '@/app/store';
import { type Board as Squares, parseBoard, PIECE_NAME, toIndex, toName } from '@/core/chess/board';
import { CLASS_INFO } from '@/core/coaching/coach';
import { applyPremoves, castleProblem, castleRook, kingOntoRook, premoveTargets } from '@/core/chess/premove';
import type { Color, MoveClass, PieceType } from '@/types';

export interface Arrow {
  from: string;
  to: string;
  tone?: 'good' | 'bad' | 'info';
}
export interface BoardProps {
  fen: string;
  orientation?: Color;
  /** Side the user may move; null for a display board. */
  movable?: Color | 'both' | null;
  onMove?: (uci: string, san: string) => void;
  /** Moves queued for when it is the player's turn. With onPremove, the waiting side can add to them. */
  premoves?: string[];
  onPremove?: (uci: string) => void;
  onCancelPremoves?: () => void;
  /** Square-picking mode (e.g. "click the threatened piece"). */
  onPick?: (square: string) => void;
  lastMove?: string | null;
  arrows?: Arrow[];
  marks?: Record<string, 'good' | 'bad' | 'info'>;
  badge?: { square: string; kind: MoveClass } | null;
  label?: string;
}

interface Placed {
  id: number;
  type: PieceType;
  color: Color;
  sq: number;
}
let nextId = 1;
const NONE: string[] = [];

/** Reuses piece identities between positions so pieces glide instead of blinking. */
function reconcile(prev: Placed[], board: Squares): Placed[] {
  const left = [...prev];
  const out: Placed[] = [];
  const todo: number[] = [];
  board.forEach((p, sq) => {
    if (!p) return;
    const i = left.findIndex((x) => x.sq === sq && x.type === p.type && x.color === p.color);
    if (i >= 0) out.push(...left.splice(i, 1));
    else todo.push(sq);
  });
  for (const sq of todo) {
    const p = board[sq]!;
    let i = left.findIndex((x) => x.type === p.type && x.color === p.color);
    if (i < 0)
      i = left.findIndex((x) => x.type === 'p' && x.color === p.color && (sq >> 3 === 0 || sq >> 3 === 7));
    out.push({ id: i >= 0 ? left.splice(i, 1)[0]!.id : nextId++, type: p.type, color: p.color, sq });
  }
  return out.sort((a, b) => a.id - b.id);
}

export const pieceUrl = (set: string, color: Color, type: PieceType) =>
  `url("${new URL(`pieces/${set}/${color}${type.toUpperCase()}.svg`, document.baseURI).href}")`;

export function Board({
  fen,
  orientation = 'w',
  movable = null,
  onMove,
  premoves = NONE,
  onPremove,
  onCancelPremoves,
  onPick,
  lastMove,
  arrows = [],
  marks = {},
  badge,
  label,
}: BoardProps) {
  const settings = useApp((s) => s.settings);
  const ref = useRef<HTMLDivElement>(null);
  const board = useMemo(() => applyPremoves(parseBoard(fen), premoves), [fen, premoves]);
  const [state, setState] = useState(() => ({ board, pieces: reconcile([], board) }));
  if (state.board !== board) setState({ board, pieces: reconcile(state.pieces, board) });
  const [selected, setSelected] = useState<{ sq: number; fen: string; early: boolean } | null>(null);
  const [drag, setDrag] = useState<{ sq: number; x: number; y: number } | null>(null);
  const [promo, setPromo] = useState<{ from: string; to: string; color: Color; early: boolean } | null>(null);
  const [focus, setFocus] = useState(orientation === 'w' ? 12 : 52);
  const wasSelected = useRef(false);

  const chess = useMemo(() => new Chess(fen), [fen]);
  const turn = chess.turn();
  const canMove = !!onMove && (movable === 'both' || movable === turn);
  // While waiting, the player's side can be moved ahead of time.
  const early = !!onPremove && !canMove && movable !== null && movable !== 'both' && movable !== turn;
  const active = canMove ? turn : early ? movable : null;
  const own = (sq: number) => active !== null && board[sq]?.color === active;
  // A piece picked up while waiting stays picked when the opponent's move arrives.
  const sel = selected && (selected.fen === fen || selected.early) && own(selected.sq) ? selected.sq : null;
  const targets = useMemo(() => {
    const to = new Set<number>();
    if (sel === null) return to;
    if (early) premoveTargets(board, fen, sel).forEach((t) => to.add(t));
    else chess.moves({ square: toName(sel) as Square, verbose: true }).forEach((m) => to.add(toIndex(m.to)));
    // The rook's own square works for castling too.
    for (const t of [...to]) {
      const rook = castleRook(board, sel, t);
      if (rook) to.add(rook.from);
    }
    return to;
  }, [board, chess, early, fen, sel]);
  const checked = chess.inCheck() ? board.findIndex((p) => p?.type === 'k' && p.color === turn) : -1;

  const view = (sq: number): [number, number] => {
    const f = sq & 7;
    const r = sq >> 3;
    return orientation === 'w' ? [f, 7 - r] : [7 - f, r];
  };
  const fromView = (x: number, y: number) => (orientation === 'w' ? (7 - y) * 8 + x : y * 8 + (7 - x));

  const attempt = (from: number, drop: number): boolean => {
    const to = kingOntoRook(board, from, drop) ?? drop;
    const uci = toName(from) + toName(to);
    if (early) {
      if (!premoveTargets(board, fen, from).includes(to)) return false;
      setSelected(null);
      if (board[from]?.type === 'p' && (to >> 3 === 0 || to >> 3 === 7))
        setPromo({ from: toName(from), to: toName(to), color: active!, early });
      else onPremove!(uci);
      return true;
    }
    const options = chess
      .moves({ square: toName(from) as Square, verbose: true })
      .filter((m) => m.to === toName(to));
    if (!options.length) return false;
    setSelected(null);
    if (options[0]!.promotion) setPromo({ from: toName(from), to: toName(to), color: turn, early });
    else onMove?.(uci, options[0]!.san);
    return true;
  };
  const explainCastle = (from: number, to: number) => {
    const why = canMove ? castleProblem(board, fen, from, to) : null;
    if (why) useApp.getState().notify(why);
  };
  /** Clicking another of your pieces selects it, except the rook you can castle with. */
  const switches = (sq: number) =>
    own(sq) && !(sel !== null && targets.has(sq) && kingOntoRook(board, sel, sq) !== null);
  const activate = (sq: number) => {
    if (onPick) return onPick(toName(sq));
    if (active === null) return;
    if (switches(sq)) return setSelected(sel !== sq ? { sq, fen, early } : null);
    if (sel !== null && attempt(sel, sq)) return;
    if (sel !== null) explainCastle(sel, sq);
    else if (premoves.length) onCancelPremoves?.();
    setSelected(null);
  };

  const at = (e: PointerEvent) => {
    const b = ref.current!.getBoundingClientRect();
    const x = (e.clientX - b.left) / b.width;
    const y = (e.clientY - b.top) / b.height;
    const inside = x >= 0 && x < 1 && y >= 0 && y < 1;
    return { x, y, sq: inside ? fromView(Math.floor(x * 8), Math.floor(y * 8)) : -1 };
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || promo || (active === null && !onPick)) return;
    const p = at(e);
    if (p.sq < 0) return;
    setFocus(p.sq);
    if (onPick) return onPick(toName(p.sq));
    wasSelected.current = sel === p.sq;
    if (switches(p.sq)) {
      setSelected({ sq: p.sq, fen, early });
      setDrag({ sq: p.sq, x: p.x, y: p.y });
      ref.current!.setPointerCapture(e.pointerId);
    } else activate(p.sq);
  };
  const up = (e: PointerEvent) => {
    if (!drag) return;
    const p = at(e);
    setDrag(null);
    if (p.sq === drag.sq) {
      if (wasSelected.current) setSelected(null);
    } else if (p.sq >= 0 && own(drag.sq) && !attempt(drag.sq, p.sq)) explainCastle(drag.sq, p.sq);
  };
  const key = (e: KeyboardEvent) => {
    const [x, y] = view(focus);
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) {
      e.preventDefault();
      e.stopPropagation();
      const nx = Math.max(0, Math.min(7, x + d[0]!));
      const ny = Math.max(0, Math.min(7, y + d[1]!));
      const sq = fromView(nx, ny);
      setFocus(sq);
      ref.current?.querySelector<HTMLElement>(`[data-sq="${toName(sq)}"]`)?.focus();
    } else if (e.key === 'Escape') {
      setSelected(null);
      onCancelPremoves?.();
    }
  };

  const interactive = active !== null || !!onPick;
  const queued = new Set(premoves.flatMap((u) => [u.slice(0, 2), u.slice(2, 4)]));
  const describe = (sq: number) => {
    const p = board[sq];
    return `${toName(sq)}${p ? `, ${p.color === 'w' ? 'white' : 'black'} ${PIECE_NAME[p.type]}` : ''}${targets.has(sq) ? (early ? ', premove here' : ', legal move') : ''}${queued.has(toName(sq)) ? ', premove' : ''}`;
  };
  const centre = (n: string): [number, number] => {
    const [x, y] = view(toIndex(n));
    return [x + 0.5, y + 0.5];
  };
  const tone = { good: '#1f9d6b', bad: '#d8434c', info: '#7650ea' };

  return (
    <div
      ref={ref}
      className={`board ${interactive ? '' : 'static'}`}
      role={interactive ? 'grid' : 'img'}
      aria-label={label ?? `Chessboard, ${turn === 'w' ? 'White' : 'Black'} to move`}
      onPointerDown={down}
      onPointerMove={(e) => drag && setDrag({ ...drag, ...at(e), sq: drag.sq })}
      onPointerUp={up}
      onPointerCancel={() => setDrag(null)}
      onContextMenu={(e) => {
        if (!onPremove) return;
        e.preventDefault();
        setSelected(null);
        onCancelPremoves?.();
      }}
      onKeyDown={interactive ? key : undefined}
      style={{ containerType: 'inline-size' }}
    >
      <div className="squares" role={interactive ? 'presentation' : undefined} aria-hidden={!interactive}>
        {Array.from({ length: 64 }, (_, i) => {
          const sq = fromView(i & 7, i >> 3);
          const name = toName(sq);
          const t = targets.has(sq);
          const cls = [
            'sq',
            ((sq & 7) + (sq >> 3)) % 2 === 0 ? 'dark' : '',
            own(sq) ? 'own' : '',
            lastMove && (lastMove.slice(0, 2) === name || lastMove.slice(2, 4) === name) ? 'last' : '',
            sq === checked ? 'check' : '',
            marks[name] ? `mark-${marks[name]}` : '',
            sel === sq ? 'selected' : '',
            t ? 'target' : '',
            queued.has(name) ? 'premove' : '',
            t && board[sq] ? 'take' : '',
          ].join(' ');
          const coords = settings.coordinates && (
            <>
              {i >> 3 === 7 && (
                <span className="coord file" aria-hidden>
                  {name[0]}
                </span>
              )}
              {(i & 7) === 0 && (
                <span className="coord rank" aria-hidden>
                  {name[1]}
                </span>
              )}
            </>
          );
          return interactive ? (
            <button
              key={name}
              type="button"
              role="gridcell"
              data-sq={name}
              className={cls}
              tabIndex={sq === focus ? 0 : -1}
              aria-label={describe(sq)}
              aria-selected={sel === sq}
              onFocus={() => setFocus(sq)}
              onClick={(e) => e.detail === 0 && activate(sq)}
            >
              {coords}
            </button>
          ) : (
            <span key={name} data-sq={name} className={cls}>
              {coords}
            </span>
          );
        })}
      </div>
      {state.pieces.map((p) => {
        const dragging = drag?.sq === p.sq;
        const [x, y] = dragging ? [drag.x * 8 - 0.5, drag.y * 8 - 0.5] : view(p.sq);
        return (
          <div
            key={p.id}
            className={`piece ${dragging ? 'dragging' : ''}`}
            data-piece={p.color + p.type + toName(p.sq)}
            style={{
              transform: `translate(${x * 100}%, ${y * 100}%)`,
              backgroundImage: pieceUrl(settings.pieces, p.color, p.type),
            }}
          />
        );
      })}
      {arrows.length > 0 && (
        <svg className="overlay" viewBox="0 0 8 8" aria-hidden>
          {arrows.map((a, i) => {
            const [x1, y1] = centre(a.from);
            const [x2, y2] = centre(a.to);
            const len = Math.hypot(x2 - x1, y2 - y1) || 1;
            const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len];
            const [bx, by] = [x2 - ux * 0.42, y2 - uy * 0.42];
            const c = tone[a.tone ?? 'info'];
            return (
              <g key={i} opacity={0.85}>
                <line
                  x1={x1 + ux * 0.3}
                  y1={y1 + uy * 0.3}
                  x2={bx}
                  y2={by}
                  stroke={c}
                  strokeWidth={0.16}
                  strokeLinecap="round"
                />
                <polygon
                  points={`${x2 - ux * 0.06},${y2 - uy * 0.06} ${bx - uy * 0.24},${by + ux * 0.24} ${bx + uy * 0.24},${by - ux * 0.24}`}
                  fill={c}
                />
              </g>
            );
          })}
        </svg>
      )}
      {badge &&
        (() => {
          const [x, y] = view(toIndex(badge.square));
          return (
            <span
              className={`badge c-${badge.kind}`}
              style={{
                left: `${Math.min(97, (x + 0.92) * 12.5)}%`,
                top: `${Math.max(3, (y + 0.1) * 12.5)}%`,
                background: 'var(--surface)',
                border: '2px solid currentColor',
              }}
              aria-hidden
            >
              {CLASS_INFO[badge.kind].symbol}
            </span>
          );
        })()}
      {promo && active === promo.color && board[toIndex(promo.from)]?.type === 'p' && (
        <div
          className="promo"
          role="dialog"
          aria-label="Choose a promotion piece"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.target === e.currentTarget && setPromo(null)}
        >
          <div>
            {(['q', 'n', 'r', 'b'] as const).map((t, i) => (
              <button
                key={t}
                type="button"
                autoFocus={i === 0}
                aria-label={PIECE_NAME[t]}
                style={{ backgroundImage: pieceUrl(settings.pieces, promo.color, t) }}
                onKeyDown={(e) => e.key === 'Escape' && setPromo(null)}
                onClick={() => {
                  setPromo(null);
                  const uci = promo.from + promo.to + t;
                  // The opponent may have moved while the choice was open.
                  if (early) return onPremove!(uci);
                  const m = chess
                    .moves({ verbose: true })
                    .find((x) => x.from === promo.from && x.to === promo.to && x.promotion === t);
                  if (m) onMove?.(uci, m.san);
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
