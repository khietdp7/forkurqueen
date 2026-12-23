import { Chess } from 'chess.js';
import { Check } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Board } from '@/components/Board';
import { Choices, Page } from '@/components/ui';
import { resultFor } from '@/core/chess/game';
import { turnOf } from '@/core/chess/board';
import { type Arena, ARENAS, ENDGAMES, type Practice } from '@/data/endgames';
import { startPosition } from '@/features/sparring/startPosition';
import { useGames, useProfile, useRating } from '@/hooks/data';

const STRENGTH = [
  { value: 0, label: 'About my level' },
  { value: 1700, label: 'Strong' },
  { value: 2400, label: 'As hard as it gets' },
];
const arenaFen = (a: Arena) => {
  const c = new Chess();
  a.moves.split(' ').forEach((m) => c.move(m));
  return c.fen();
};

export function Endgames() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const profile = useProfile();
  const rating = useRating();
  const games = useGames();
  const [strength, setStrength] = useState(2400);
  const arenas = useMemo(() => ARENAS.map((a) => ({ ...a, fen: arenaFen(a) })), []);
  if (!profile || !rating || !games) return null;

  const record = (p: { id: string; goal: 'win' | 'draw' }) => {
    const tries = games.filter((g) => g.scenarioId === p.id);
    const done = tries.filter((g) =>
      p.goal === 'win' ? resultFor(g) === 'win' : resultFor(g) !== 'loss',
    ).length;
    return { tries: tries.length, done };
  };
  const status = (p: { id: string; goal: 'win' | 'draw' }) => {
    const r = record(p);
    return r.tries ? (
      <span className={r.done ? 'good' : 'dim'}>
        {r.done ? <Check size={14} aria-hidden /> : null} {r.done} of {r.tries} tries
      </span>
    ) : null;
  };
  const play = async (p: {
    id: string;
    title: string;
    fen: string;
    goal: 'win' | 'draw';
    color?: 'w' | 'b';
  }) => {
    await startPosition({ ...p, elo: strength || rating.rating, profile, playerElo: rating.rating });
    nav('/sparring/play');
  };

  const open = ENDGAMES.find((e) => e.id === params.get('study'));
  if (open)
    return (
      <Study
        p={open}
        onBack={() => setParams({})}
        onPlay={() => void play(open)}
        status={status(open)}
        strength={strength}
        setStrength={setStrength}
      />
    );

  const groups = [...new Set(ENDGAMES.map((e) => e.group))];
  return (
    <Page title="Endgames" intro="Learn the method, then prove it against an opponent who fights back.">
      <div className="stack" style={{ '--gap': '2.5rem' } as React.CSSProperties}>
        {groups.map((g) => (
          <section key={g} className="stack">
            <h2>{g}</h2>
            <div className="gallery">
              {ENDGAMES.filter((e) => e.group === g).map((e) => (
                <button key={e.id} onClick={() => setParams({ study: e.id })}>
                  <Board fen={e.fen} orientation={turnOf(e.fen)} />
                  <strong style={{ display: 'block', marginTop: '0.5rem' }}>{e.title}</strong>
                  <span className="small dim">
                    {e.goal === 'win' ? 'Win' : 'Hold the draw'} as{' '}
                    {turnOf(e.fen) === 'w' ? 'White' : 'Black'}.{' '}
                  </span>
                  <span className="small">{status(e)}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        <section className="stack">
          <h2>Middlegame scenarios</h2>
          <p className="dim">Typical situations worth playing more than once.</p>
          <Choices label="Opponent" value={strength} onChange={setStrength} options={STRENGTH} />
          <div className="gallery">
            {arenas.map((a) => (
              <div key={a.id} className="stack" style={{ '--gap': '0.5rem' } as React.CSSProperties}>
                <Board fen={a.fen} orientation={a.color} />
                <strong>{a.title}</strong>
                <p className="small dim">{a.idea}</p>
                <p className="small">{status(a)}</p>
                <button
                  className="btn"
                  style={{ alignSelf: 'flex-start', border: '1px solid var(--line)', padding: '0 1rem' }}
                  onClick={() => void play(a)}
                >
                  Play as {a.color === 'w' ? 'White' : 'Black'}
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </Page>
  );
}

function Study({
  p,
  onBack,
  onPlay,
  status,
  strength,
  setStrength,
}: {
  p: Practice;
  onBack: () => void;
  onPlay: () => void;
  status: React.ReactNode;
  strength: number;
  setStrength: (n: number) => void;
}) {
  return (
    <Page
      title={p.title}
      intro={`${p.goal === 'win' ? 'Win' : 'Hold the draw'} as ${turnOf(p.fen) === 'w' ? 'White' : 'Black'}`}
      actions={
        <button className="btn ghost" onClick={onBack}>
          All endgames
        </button>
      }
      bare
    >
      <div className="play">
        <div className="board-col">
          <Board fen={p.fen} orientation={turnOf(p.fen)} />
        </div>
        <div className="side stack" style={{ '--gap': '1.25rem' } as React.CSSProperties}>
          <p style={{ fontSize: '1.125rem' }}>{p.idea}</p>
          <ol
            className="stack"
            style={{ paddingLeft: '1.2rem', listStyle: 'decimal', '--gap': '0.5rem' } as React.CSSProperties}
          >
            {p.method.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ol>
          <Choices label="Opponent" value={strength} onChange={setStrength} options={STRENGTH} />
          <div className="row">
            <button className="btn primary big" onClick={onPlay}>
              Play it out
            </button>
            {status}
          </div>
          <p className="small dim">
            {p.basis === 'known'
              ? 'The result with best play is established endgame theory. Your opponent still plays from an engine, not from tables.'
              : 'This result is an engine estimate, not a proven one.'}
          </p>
        </div>
      </div>
    </Page>
  );
}
