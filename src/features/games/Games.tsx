import { Import } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApp } from '@/app/store';
import { ago, Empty, Page } from '@/components/ui';
import { opponentElo, opponentOf, resultFor } from '@/core/chess/game';
import { ANALYSIS_VERSION } from '@/core/classification/classify';
import { useGames, useOwned, useProfile } from '@/hooks/data';
import { analyzePending, useQueue } from '@/services/runtime';
import type { GameAnalysis, GameSource, TimeClass } from '@/types';
import { ImportPanel } from './ImportPanel';

export const SOURCE_NAME: Record<GameSource, string> = {
  chesscom: 'Chess.com',
  pgn: 'PGN',
  sparring: 'Sparring',
  'sparring-blind': 'Blind sparring',
  diagnostic: 'Diagnostic',
  adaptive: 'Adaptive',
  guided: 'Guided',
  scenario: 'Scenario',
};
const PER_PAGE = 25;

export function Games() {
  const [params, setParams] = useSearchParams();
  const profile = useProfile();
  const games = useGames();
  const analyses = useOwned<GameAnalysis>('analyses');
  const queue = useQueue();
  const notify = useApp((s) => s.notify);
  const [source, setSource] = useState<'all' | 'external' | 'internal'>('all');
  const [time, setTime] = useState<TimeClass | 'all'>('all');
  const [result, setResult] = useState('all');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const byId = useMemo(() => new Map(analyses?.map((a) => [a.gameId, a])), [analyses]);
  if (!profile || !games) return null;

  const showImport = params.has('import');
  const list = games.filter((g) => {
    const external = g.source === 'chesscom' || g.source === 'pgn';
    return (
      (source === 'all' || (source === 'external') === external) &&
      (time === 'all' || g.timeClass === time) &&
      (result === 'all' || resultFor(g) === result) &&
      (!q ||
        `${g.white} ${g.black} ${g.opening?.name ?? ''} ${g.opening?.eco ?? ''}`
          .toLowerCase()
          .includes(q.toLowerCase()))
    );
  });
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const at = Math.min(page, pages - 1);
  const pending = games.filter(
    (g) => (g.analyzedVersion ?? 0) < ANALYSIS_VERSION && g.moves.length > 1,
  ).length;
  const waiting = new Set([queue.current?.gameId, ...queue.items.map((i) => i.gameId)]);
  const reset =
    <T,>(f: (v: T) => void) =>
    (v: T) => {
      f(v);
      setPage(0);
    };

  return (
    <Page
      title="My games"
      intro={
        games.length ? `${games.length} ${games.length === 1 ? 'game' : 'games'} on this device` : undefined
      }
      actions={
        <>
          {pending > 0 && (
            <button
              className="btn"
              onClick={() =>
                void analyzePending(profile.id, 50).then((n) =>
                  notify(`${n} ${n === 1 ? 'game' : 'games'} queued, newest first.`),
                )
              }
            >
              Analyse {Math.min(pending, 50)} pending
            </button>
          )}
          {!showImport && (
            <button className="btn primary" onClick={() => setParams({ import: '1' })}>
              <Import size={18} /> Import games
            </button>
          )}
        </>
      }
    >
      {showImport && <ImportPanel profile={profile} onDone={() => setParams({})} />}
      {!games.length ? (
        !showImport && (
          <Empty
            title="No games yet"
            actions={
              <>
                <button className="btn primary" onClick={() => setParams({ import: '1' })}>
                  Import games
                </button>
                <Link className="btn" to="/sparring">
                  Play a sparring game
                </Link>
              </>
            }
          >
            Bring in finished games from Chess.com or any PGN file, or play one here. Every game gets the same
            analysis.
          </Empty>
        )
      ) : (
        <>
          <div className="row" style={{ marginBottom: '1rem' }}>
            <input
              className="input"
              style={{ width: '16rem' }}
              placeholder="Player or opening"
              aria-label="Search by player or opening"
              value={q}
              onChange={(e) => reset(setQ)(e.target.value)}
            />
            <select
              className="input"
              style={{ width: 'auto' }}
              aria-label="Source"
              value={source}
              onChange={(e) => reset(setSource)(e.target.value as typeof source)}
            >
              <option value="all">All sources</option>
              <option value="external">Imported</option>
              <option value="internal">Played here</option>
            </select>
            <select
              className="input"
              style={{ width: 'auto' }}
              aria-label="Time control"
              value={time}
              onChange={(e) => reset(setTime)(e.target.value as typeof time)}
            >
              <option value="all">Any time control</option>
              {['bullet', 'blitz', 'rapid', 'classical', 'daily', 'untimed'].map((t) => (
                <option key={t} value={t}>
                  {t[0]!.toUpperCase() + t.slice(1)}
                </option>
              ))}
            </select>
            <select
              className="input"
              style={{ width: 'auto' }}
              aria-label="Result"
              value={result}
              onChange={(e) => reset(setResult)(e.target.value)}
            >
              <option value="all">Any result</option>
              <option value="win">Won</option>
              <option value="draw">Drawn</option>
              <option value="loss">Lost</option>
            </select>
          </div>
          {!list.length && <p className="dim">No games match these filters.</p>}
          {list.length > 0 && (
            <table className="table">
              <thead>
                <tr>
                  <th>Result</th>
                  <th>Opponent</th>
                  <th className="hide-sm">Opening</th>
                  <th className="hide-sm">Source</th>
                  <th>Accuracy</th>
                  <th className="hide-sm">Played</th>
                </tr>
              </thead>
              <tbody>
                {list.slice(at * PER_PAGE, (at + 1) * PER_PAGE).map((g) => {
                  const r = resultFor(g);
                  const an = byId.get(g.id);
                  const acc = an && g.playerColor ? an.accuracy[g.playerColor] : null;
                  return (
                    <tr key={g.id}>
                      <td className={r === 'win' ? 'good' : r === 'loss' ? 'bad' : 'dim'}>
                        {r === 'win' ? 'Won' : r === 'loss' ? 'Lost' : r === 'draw' ? 'Drew' : g.result}
                      </td>
                      <td>
                        <Link to={`/games/${g.id}`}>
                          {g.playerColor ? opponentOf(g) : `${g.white} vs ${g.black}`}
                        </Link>
                        {opponentElo(g) && g.playerColor && (
                          <span className="dim num"> {opponentElo(g)}</span>
                        )}
                        <span className="small dim" style={{ display: 'block' }}>
                          as{' '}
                          {g.playerColor === 'w' ? 'White' : g.playerColor === 'b' ? 'Black' : 'unknown side'}
                          , {g.timeClass}
                        </span>
                      </td>
                      <td className="hide-sm">{g.opening?.name ?? <span className="dim">Unnamed</span>}</td>
                      <td className="hide-sm dim">{SOURCE_NAME[g.source]}</td>
                      <td className="num">
                        {acc != null ? (
                          `${Math.round(acc)}%`
                        ) : an ? (
                          'Too short'
                        ) : (
                          <span className="dim">{waiting.has(g.id) ? 'Waiting' : 'Not analysed'}</span>
                        )}
                      </td>
                      <td className="hide-sm dim">{ago(g.playedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {pages > 1 && (
            <div className="row" style={{ marginTop: '1rem' }}>
              <button className="btn" disabled={at === 0} onClick={() => setPage(at - 1)}>
                Newer
              </button>
              <span className="num dim">
                Page {at + 1} of {pages}
              </span>
              <button className="btn" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>
                Older
              </button>
            </div>
          )}
        </>
      )}
    </Page>
  );
}
