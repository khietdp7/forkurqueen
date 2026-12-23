import { Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '@/app/store';
import { Board } from '@/components/Board';
import { Empty, Page } from '@/components/ui';
import { fenBefore, opponentOf } from '@/core/chess/game';
import { turnOf } from '@/core/chess/board';
import { SKILLS } from '@/core/player-model/evidence';
import { startPosition } from '@/features/sparring/startPosition';
import { useGames, useOwned, useProfile, useRating } from '@/hooks/data';
import { db } from '@/services/storage/db';
import type { Attempt, Exercise, SavedPosition, SkillOpportunity } from '@/types';

type Tab = 'museum' | 'brilliant' | 'saved';

export function Collection() {
  const nav = useNavigate();
  const notify = useApp((s) => s.notify);
  const profile = useProfile();
  const rating = useRating();
  const games = useGames();
  const exercises = useOwned<Exercise>('exercises');
  const positions = useOwned<SavedPosition>('positions');
  const attempts = useOwned<Attempt>('attempts');
  const opps = useOwned<SkillOpportunity>('opportunities');
  const [tab, setTab] = useState<Tab>('museum');
  const [limit, setLimit] = useState(12);
  const cost = useMemo(() => {
    const m = new Map<string, number>();
    opps?.forEach(
      (o) =>
        !o.success && m.set(`${o.gameId}:${o.ply}`, Math.max(o.cost, m.get(`${o.gameId}:${o.ply}`) ?? 0)),
    );
    return m;
  }, [opps]);
  if (!profile || !rating || !games || !exercises || !positions || !attempts) return null;

  const museum = exercises
    .filter((e) => e.origin === 'mistake')
    .sort((a, b) => (cost.get(`${b.gameId}:${b.ply}`) ?? 0) - (cost.get(`${a.gameId}:${a.ply}`) ?? 0));
  const beaten = new Set(attempts.filter((a) => a.correct && !a.hints).map((a) => a.exerciseId));
  const brilliant = positions.filter((p) => p.kind === 'brilliant').sort((a, b) => b.createdAt - a.createdAt);
  const saved = positions.filter((p) => p.kind === 'saved').sort((a, b) => b.createdAt - a.createdAt);
  const gameOf = (id?: string) => games.find((g) => g.id === id);
  const playFrom = async (p: SavedPosition) => {
    await startPosition({
      id: `saved:${p.id}`,
      title: p.label,
      fen: p.fen,
      goal: 'win',
      elo: rating.rating,
      profile,
      playerElo: rating.rating,
    });
    nav('/sparring/play');
  };

  return (
    <Page title="Collection" intro="The moves worth keeping, for better and worse.">
      <div className="tabs" role="tablist" style={{ marginBottom: '1.5rem' }}>
        {(
          [
            ['museum', `Blunder museum (${museum.length})`],
            ['brilliant', `Brilliant moves (${brilliant.length})`],
            ['saved', `Saved positions (${saved.length})`],
          ] as [Tab, string][]
        ).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>

      {tab === 'museum' &&
        (museum.length ? (
          <>
            <p className="dim" style={{ marginBottom: '1rem' }}>
              Your costliest mistakes, worst first. Solve one and it gets a plaque.
            </p>
            <div className="gallery">
              {museum.slice(0, limit).map((e) => {
                const g = gameOf(e.gameId);
                if (!g) return null;
                const m = g.moves[e.ply! - 1]!;
                return (
                  <Link key={e.id} to={`/games/${g.id}?retry=${e.ply}`}>
                    <Board
                      fen={fenBefore(g, e.ply!)}
                      orientation={turnOf(e.fen)}
                      arrows={[{ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), tone: 'bad' }]}
                    />
                    <strong style={{ display: 'block', marginTop: '0.5rem' }}>
                      {m.san} against {opponentOf(g)}
                    </strong>
                    <span className="small dim">{SKILLS[e.skill].name}. </span>
                    <span className={`small ${beaten.has(e.id) ? 'good' : 'dim'}`}>
                      {beaten.has(e.id) ? 'You have beaten this one.' : 'Try it again'}
                    </span>
                  </Link>
                );
              })}
            </div>
            {museum.length > limit && (
              <button className="btn" style={{ marginTop: '1.5rem' }} onClick={() => setLimit(limit + 12)}>
                Show more
              </button>
            )}
          </>
        ) : (
          <Empty
            title="The museum is empty"
            actions={
              <Link className="btn primary" to="/sparring">
                Play a game
              </Link>
            }
          >
            Serious mistakes from your analysed games are exhibited here, so you can come back and beat them.
          </Empty>
        ))}

      {tab === 'brilliant' &&
        (brilliant.length ? (
          <div className="gallery">
            {brilliant.map((p) => {
              const g = gameOf(p.gameId);
              const m = g?.moves[p.ply! - 1];
              return (
                <Link key={p.id} to={`/games/${p.gameId}?ply=${p.ply}`}>
                  <Board
                    fen={p.fen}
                    orientation={turnOf(p.fen)}
                    arrows={m ? [{ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), tone: 'good' }] : []}
                  />
                  <strong style={{ display: 'block', marginTop: '0.5rem' }}>{p.label}</strong>
                  {g && <span className="small dim">Against {opponentOf(g)}</span>}
                </Link>
              );
            })}
          </div>
        ) : (
          <Empty title="No brilliant moves yet">
            A move lands here when you give up material, the engine confirms it was right, and you were not
            already winning easily. That is rare for everyone.
          </Empty>
        ))}

      {tab === 'saved' &&
        (saved.length ? (
          <div className="gallery">
            {saved.map((p) => (
              <div key={p.id} className="stack" style={{ '--gap': '0.4rem' } as React.CSSProperties}>
                <Link to={`/analysis?fen=${encodeURIComponent(p.fen)}`}>
                  <Board fen={p.fen} orientation={turnOf(p.fen)} />
                </Link>
                <strong>{p.label}</strong>
                <div className="row between">
                  <button
                    className="btn"
                    style={{ border: '1px solid var(--line)', padding: '0 1rem' }}
                    onClick={() => void playFrom(p)}
                  >
                    Play from here
                  </button>
                  <button
                    className="btn icon ghost"
                    style={{ justifyContent: 'center' }}
                    aria-label={`Remove ${p.label}`}
                    onClick={() => void db.positions.delete(p.id).then(() => notify('Position removed.'))}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty title="No saved positions">
            Use the bookmark in a game review or on the analysis board to keep a position.
          </Empty>
        ))}
    </Page>
  );
}
