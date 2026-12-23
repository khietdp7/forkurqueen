import { Chess, type Square } from 'chess.js';
import { type KeyboardEvent, type PointerEvent, useMemo, useRef, useState } from 'react';
import { useApp } from '@/app/store';
import { parseBoard, PIECE_NAME, toIndex, toName } from '@/core/chess/board';
import { CLASS_INFO } from '@/core/coaching/coach';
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

/** Reuses piece identities between positions so pieces glide instead of blinking. */
function reconcile(prev: Placed[], fen: string): Placed[] {
  const board = parseBoard(fen);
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
  onPick,
  lastMove,
  arrows = [],
  marks = {},
  badge,
  label,
}: BoardProps) {
  const settings = useApp((s) => s.settings);
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState(() => ({ fen, pieces: reconcile([], fen) }));
  if (state.fen !== fen) setState({ fen, pieces: reconcile(state.pieces, fen) });
  const [selected, setSelected] = useState<{ sq: number; fen: string } | null>(null);
  const [drag, setDrag] = useState<{ sq: number; x: number; y: number } | null>(null);
  const [promo, setPromo] = useState<{ from: string; to: string; fen: string } | null>(null);
  const [focus, setFocus] = useState(orientation === 'w' ? 12 : 52);
  const wasSelected = useRef(false);

  const chess = useMemo(() => new Chess(fen), [fen]);
  const turn = chess.turn();
  const canMove = !!onMove && (movable === 'both' || movable === turn);
  const sel = selected && selected.fen === fen && canMove ? selected.sq : null;
  const board = useMemo(() => parseBoard(fen), [fen]);
  const targets = useMemo(
    () => (sel === null ? [] : chess.moves({ square: toName(sel) as Square, verbose: true })),
    [chess, sel],
  );
  const checked = chess.inCheck() ? board.findIndex((p) => p?.type === 'k' && p.color === turn) : -1;
  const own = (sq: number) => canMove && board[sq]?.color === turn;

  const view = (sq: number): [number, number] => {
    const f = sq & 7;
    const r = sq >> 3;
    return orientation === 'w' ? [f, 7 - r] : [7 - f, r];
  };
  const fromView = (x: number, y: number) => (orientation === 'w' ? (7 - y) * 8 + x : y * 8 + (7 - x));

  const attempt = (from: number, to: number): boolean => {
    const options = chess
      .moves({ square: toName(from) as Square, verbose: true })
      .filter((m) => m.to === toName(to));
    if (!options.length) return false;
    setSelected(null);
    if (options[0]!.promotion) setPromo({ from: toName(from), to: toName(to), fen });
    else onMove?.(toName(from) + toName(to), options[0]!.san);
    return true;
  };
  const activate = (sq: number) => {
    if (onPick) return onPick(toName(sq));
    if (!canMove) return;
    if (sel !== null && sel !== sq && attempt(sel, sq)) return;
    setSelected(own(sq) && sel !== sq ? { sq, fen } : null);
  };

  const at = (e: PointerEvent) => {
    const b = ref.current!.getBoundingClientRect();
    const x = (e.clientX - b.left) / b.width;
    const y = (e.clientY - b.top) / b.height;
    const inside = x >= 0 && x < 1 && y >= 0 && y < 1;
    return { x, y, sq: inside ? fromView(Math.floor(x * 8), Math.floor(y * 8)) : -1 };
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || promo || (!canMove && !onPick)) return;
    const p = at(e);
    if (p.sq < 0) return;
    setFocus(p.sq);
    if (onPick) return onPick(toName(p.sq));
    wasSelected.current = sel === p.sq;
    if (own(p.sq)) {
      setSelected({ sq: p.sq, fen });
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
    } else if (p.sq >= 0) attempt(drag.sq, p.sq);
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
    } else if (e.key === 'Escape') setSelected(null);
  };

  const interactive = canMove || !!onPick;
  const describe = (sq: number) => {
    const p = board[sq];
    return `${toName(sq)}${p ? `, ${p.color === 'w' ? 'white' : 'black'} ${PIECE_NAME[p.type]}` : ''}${targets.some((t) => t.to === toName(sq)) ? ', legal move' : ''}`;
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
      onKeyDown={interactive ? key : undefined}
      style={{ containerType: 'inline-size' }}
    >
      <div className="squares" role={interactive ? 'presentation' : undefined} aria-hidden={!interactive}>
        {Array.from({ length: 64 }, (_, i) => {
          const sq = fromView(i & 7, i >> 3);
          const name = toName(sq);
          const t = targets.find((m) => m.to === name);
          const cls = [
            'sq',
            ((sq & 7) + (sq >> 3)) % 2 === 0 ? 'dark' : '',
            own(sq) ? 'own' : '',
            lastMove && (lastMove.slice(0, 2) === name || lastMove.slice(2, 4) === name) ? 'last' : '',
            sq === checked ? 'check' : '',
            marks[name] ? `mark-${marks[name]}` : '',
            sel === sq ? 'selected' : '',
            t ? 'target' : '',
            t?.captured ? 'take' : '',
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
      {promo && promo.fen === fen && (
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
                style={{ backgroundImage: pieceUrl(settings.pieces, turn, t) }}
                onKeyDown={(e) => e.key === 'Escape' && setPromo(null)}
                onClick={() => {
                  setPromo(null);
                  const m = chess
                    .moves({ verbose: true })
                    .find((x) => x.from === promo.from && x.to === promo.to && x.promotion === t)!;
                  onMove?.(promo.from + promo.to + t, m.san);
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
