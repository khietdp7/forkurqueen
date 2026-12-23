import { type ReactNode, useEffect, useId, useRef } from 'react';
import { expectedScore, formatScore } from '@/core/engine/score';
import type { Color, GameMove, MoveAnalysis, Score } from '@/types';
import { CLASS_INFO } from '@/core/coaching/coach';
import { Mascot } from './Mascot';

export function Page({
  title,
  intro,
  actions,
  children,
  bare,
}: {
  title: string;
  intro?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  bare?: boolean;
}) {
  useEffect(() => {
    document.title = `${title} – Fork Ur Queen`;
  }, [title]);
  return (
    <div className="page" style={bare ? { maxWidth: '80rem' } : undefined}>
      <header className="page-head row between">
        <div>
          <h1>{title}</h1>
          {intro && <p>{intro}</p>}
        </div>
        {actions && <div className="row">{actions}</div>}
      </header>
      {children}
    </div>
  );
}

export function Choices<T extends string | number>({
  label,
  value,
  options,
  onChange,
  hideLabel,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  hideLabel?: boolean;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className={hideLabel ? 'vh' : undefined}>{label}</legend>
      <div className="choices">
        {options.map((o) => (
          <label className="choice" key={o.value}>
            <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function MultiChoices<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T[];
  options: { value: T; label: string }[];
  onChange: (v: T[]) => void;
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className="choices">
        {options.map((o) => (
          <label className="choice" key={o.value}>
            <input
              type="checkbox"
              checked={value.includes(o.value)}
              onChange={(e) =>
                onChange(e.target.checked ? [...value, o.value] : value.filter((v) => v !== o.value))
              }
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Empty({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="stack" style={{ alignItems: 'flex-start', padding: '1.5rem 0', maxWidth: '34rem' }}>
      <Mascot size={72} />
      <h2>{title}</h2>
      <p className="dim">{children}</p>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="modal" onClose={onClose} aria-label={title}>
      {open && (
        <div className="stack">
          <h2>{title}</h2>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function EvalBar({ score, orientation }: { score: Score | null; orientation: Color }) {
  const white = score ? expectedScore(score, 'w') : 0.5;
  const text = score ? formatScore(score) : '';
  const whiteBottom = orientation === 'w';
  const whiteAhead = white >= 0.5;
  return (
    <div className="evalbar" role="img" aria-label={score ? `Evaluation ${text}` : 'No evaluation yet'}>
      <i style={{ height: `${white * 100}%`, [whiteBottom ? 'bottom' : 'top']: 0 }} />
      <span
        style={{
          [whiteAhead === whiteBottom ? 'bottom' : 'top']: 2,
          color: whiteAhead ? '#1b1827' : '#f5f3fa',
        }}
      >
        {text.replace(/^[+−-]/, '')}
      </span>
    </div>
  );
}

const W = 600;
const H = 100;
/** White's expected score across the game. Errors are marked by shape as well as colour. */
export function Timeline({
  scores,
  moves,
  ply,
  onSelect,
}: {
  scores: Score[];
  moves?: MoveAnalysis[];
  ply: number;
  onSelect: (ply: number) => void;
}) {
  const n = Math.max(1, scores.length - 1);
  const x = (i: number) => (i / n) * W;
  const y = (s: Score) => H - expectedScore(s, 'w') * H;
  const line = scores.map((s, i) => `${x(i).toFixed(1)},${y(s).toFixed(1)}`).join(' L');
  const flagged =
    moves?.filter((m) => ['blunder', 'mistake', 'miss', 'brilliant'].includes(m.classification)) ?? [];
  return (
    <svg
      className="timeline"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Evaluation timeline over ${n} half-moves with ${flagged.length} marked moments`}
      onClick={(e) => {
        const b = e.currentTarget.getBoundingClientRect();
        onSelect(Math.round(((e.clientX - b.left) / b.width) * n));
      }}
    >
      <rect width={W} height={H} fill="var(--eval-black)" />
      {scores.length > 1 && (
        <path d={`M0,${H} L${line} L${x(scores.length - 1)},${H} Z`} fill="var(--eval-white)" />
      )}
      <line
        x1="0"
        x2={W}
        y1={H / 2}
        y2={H / 2}
        stroke="var(--violet)"
        strokeWidth="1"
        strokeDasharray="4 4"
        vectorEffect="non-scaling-stroke"
      />
      {flagged.map((m) => (
        <line
          key={m.ply}
          x1={x(m.ply)}
          x2={x(m.ply)}
          y1={m.classification === 'blunder' || m.classification === 'miss' ? 0 : H * 0.6}
          y2={H}
          stroke={
            m.classification === 'brilliant'
              ? 'var(--brilliant)'
              : m.classification === 'mistake'
                ? 'var(--warn)'
                : 'var(--bad)'
          }
          strokeWidth="2.5"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <line
        x1={x(ply)}
        x2={x(ply)}
        y1="0"
        y2={H}
        stroke="var(--gold)"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function MoveList({
  moves,
  analysis,
  ply,
  onSelect,
  startsBlack,
}: {
  moves: Pick<GameMove, 'san' | 'ply'>[];
  analysis?: MoveAnalysis[];
  ply: number;
  onSelect?: (ply: number) => void;
  startsBlack?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ref.current;
    const el = box?.querySelector<HTMLElement>('[aria-current="true"]');
    if (box && el) box.scrollTop = el.offsetTop - box.offsetTop - box.clientHeight / 2;
  }, [ply, moves.length]);
  const cells = startsBlack ? [null, ...moves] : moves;
  const rows = Array.from(
    { length: Math.ceil(cells.length / 2) },
    (_, i) => [cells[i * 2], cells[i * 2 + 1]] as const,
  );
  const cell = (m: Pick<GameMove, 'san' | 'ply'> | null | undefined, key: string) => {
    if (!m) return <span key={key} />;
    const a = analysis?.[m.ply - 1];
    const show = a && !['good', 'excellent', 'forced'].includes(a.classification);
    return (
      <button
        key={key}
        type="button"
        aria-current={ply === m.ply}
        onClick={() => onSelect?.(m.ply)}
        disabled={!onSelect}
      >
        {m.san}
        {show && (
          <span className={`glyph c-${a.classification}`} title={CLASS_INFO[a.classification].label}>
            <span aria-hidden>{CLASS_INFO[a.classification].symbol}</span>
            <span className="vh">{CLASS_INFO[a.classification].label}</span>
          </span>
        )}
      </button>
    );
  };
  return (
    <div className="moves" ref={ref} aria-label="Moves">
      {rows.map(([w, b], i) => [
        <span className="n" key={`n${i}`}>
          {i + 1}.
        </span>,
        cell(w, `w${i}`),
        cell(b, `b${i}`),
      ])}
    </div>
  );
}

/** Rating history. Drawn only when there are enough points to mean something. */
export function RatingChart({ points }: { points: { at: number; rating: number }[] }) {
  if (points.length < 3) return null;
  const v = points.map((p) => p.rating);
  const [lo, hi] = [Math.min(...v) - 30, Math.max(...v) + 30];
  const path = v
    .map(
      (r, i) => `${((i / (v.length - 1)) * 100).toFixed(2)},${(60 - ((r - lo) / (hi - lo)) * 60).toFixed(2)}`,
    )
    .join(' L');
  return (
    <figure style={{ margin: 0 }}>
      <svg
        viewBox="0 0 100 60"
        preserveAspectRatio="none"
        style={{ width: '100%', height: '6rem', display: 'block' }}
        role="img"
        aria-label={`Sparring rating from ${v[0]} to ${v.at(-1)} over ${v.length} games`}
      >
        <path
          d={`M${path}`}
          fill="none"
          stroke="var(--violet)"
          strokeWidth="2.5"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
      </svg>
      <figcaption className="small dim num row between">
        <span>First game {v[0]}</span>
        <span>
          Low {Math.min(...v)}, high {Math.max(...v)}
        </span>
        <span>Now {v.at(-1)}</span>
      </figcaption>
    </figure>
  );
}

export const ago = (t: number): string => {
  if (!t) return 'Date unknown';
  const d = Math.floor((Date.now() - t) / 86_400_000);
  if (d < 1) return new Date(t).toDateString() === new Date().toDateString() ? 'Today' : 'Yesterday';
  if (d < 7) return `${d + 0} ${d === 1 ? 'day' : 'days'} ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

/** The same, for use inside a sentence. */
export const agoInline = (t: number) => ago(t).replace(/^(Today|Yesterday|Date)/, (w) => w.toLowerCase());

export function download(name: string, text: string, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
