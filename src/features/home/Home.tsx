import { ArrowRight, FlaskConical, Import, Swords, Target } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Board } from '@/components/Board';
import { ago, agoInline, Page, RatingChart } from '@/components/ui';
import { explainMove } from '@/core/coaching/coach';
import { fenBefore, opponentOf, resultFor } from '@/core/chess/game';
import { assess, rankWeaknesses } from '@/core/player-model/assess';
import { SKILLS } from '@/core/player-model/evidence';
import { isDue } from '@/core/training/srs';
import { useGames, useOwned, useProfile, useRating } from '@/hooks/data';
import { useQueue } from '@/services/runtime';
import type { GameAnalysis, ReviewState, SkillOpportunity, TrainingSession } from '@/types';

export function Home() {
  const profile = useProfile();
  const games = useGames();
  const analyses = useOwned<GameAnalysis>('analyses');
  const opps = useOwned<SkillOpportunity>('opportunities');
  const reviews = useOwned<ReviewState>('reviews');
  const sessions = useOwned<TrainingSession>('sessions');
  const rating = useRating();
  const queue = useQueue();
  const level = profile?.explanation ?? 'beginner';

  const weakness = useMemo(() => (opps ? rankWeaknesses(assess(opps))[0] : undefined), [opps]);
  /** The most instructive moment of the latest analysed game. */
  const moment = useMemo(() => {
    for (const g of games?.slice(0, 15) ?? []) {
      const an = analyses?.find((a) => a.gameId === g.id);
      const ply = g.playerColor && an?.keyPlies[0];
      if (an && ply) return { game: g, move: an.moves[ply - 1]!, fen: fenBefore(g, ply) };
    }
    return null;
  }, [games, analyses]);

  if (!profile || !games || !analyses || !opps || !reviews || !sessions || !rating) return null;
  const latest = games[0];
  const latestDone = latest && analyses.some((a) => a.gameId === latest.id);
  const due = reviews.filter((r) => isDue(r, Date.now())).length;
  const open = sessions.find((s) => !s.finishedAt && s.items.some((i) => !i.done));
  const x = moment && explainMove(moment.move, moment.game, level);
  const recent = games.filter((g) => resultFor(g)).slice(0, 10);
  const tally = (r: string) => recent.filter((g) => resultFor(g) === r).length;
  const imported = Object.entries(profile.chesscomRatings ?? {});

  return (
    <Page title={games.length ? `Welcome back, ${profile.name}` : `Welcome, ${profile.name}`} bare>
      <div className="play" style={{ marginBottom: '2.5rem' }}>
        <div className="board-col">
          {moment ? (
            <Link
              to={`/games/${moment.game.id}?ply=${moment.move.ply}`}
              aria-label={`Open the position before ${moment.move.san}`}
              style={{ display: 'block' }}
            >
              <Board
                fen={moment.fen}
                orientation={moment.move.color}
                arrows={[{ from: moment.move.uci.slice(0, 2), to: moment.move.uci.slice(2, 4), tone: 'bad' }]}
              />
            </Link>
          ) : (
            <Board
              fen="r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4"
              label="An Italian Game position"
            />
          )}
        </div>
        <div className="stack side" style={{ '--gap': '1.5rem' } as React.CSSProperties}>
          {moment && x ? (
            <section className="stack" style={{ '--gap': '0.6rem' } as React.CSSProperties}>
              <p className="dim">
                From your game against {opponentOf(moment.game)}, {agoInline(moment.game.playedAt)}
              </p>
              <h2 style={{ fontSize: '1.5rem' }}>{x.headline}</h2>
              <p>{x.what}</p>
              {x.spot && <p className="dim">{x.spot}</p>}
              <div className="row">
                <Link className="btn" to={`/games/${moment.game.id}?retry=${moment.move.ply}`}>
                  Try this position again
                </Link>
              </div>
            </section>
          ) : (
            <section className="stack" style={{ '--gap': '0.6rem' } as React.CSSProperties}>
              <h2 style={{ fontSize: '1.5rem' }}>
                {games.length
                  ? 'Your first review is on its way'
                  : 'Play one game and we will take it from there'}
              </h2>
              <p className="dim">
                {games.length
                  ? queue.current
                    ? 'Your games are being analysed. The most useful moment will show up here.'
                    : 'Analyse a game to see the moment worth learning from.'
                  : 'A sparring game or an imported one is enough. You will see what decided it, in plain language, and get exercises from your own mistakes.'}
              </p>
            </section>
          )}
          <div className="row">
            <Link className="btn primary big" to="/sparring">
              <Swords size={18} /> Start sparring
            </Link>
            {latest && !latestDone && !queue.current && (
              <button
                className="btn big"
                onClick={() => queue.add([{ gameId: latest.id, preset: 'standard' }], true)}
              >
                <FlaskConical size={18} /> Analyse latest game
              </button>
            )}
            {(games.length > 0 || due > 0) && (
              <Link className="btn big" to={open ? `/training/${open.id}` : '/training'}>
                <Target size={18} /> {open ? 'Continue training' : 'Train'}
              </Link>
            )}
            <Link className="btn big" to="/games?import=1">
              <Import size={18} /> Import games
            </Link>
          </div>
          <dl className="stack" style={{ margin: 0, '--gap': '0.9rem' } as React.CSSProperties}>
            <div className="row between">
              <dt>
                Sparring strength
                <div className="small dim">Estimated from {rating.basis}</div>
              </dt>
              <dd style={{ margin: 0, textAlign: 'right' }} className="num">
                <strong style={{ font: '600 1.5rem var(--display)' }}>{rating.rating}</strong>
                <div className="small dim">give or take {rating.deviation}</div>
              </dd>
            </div>
            {imported.length > 0 && (
              <div className="row between">
                <dt>Chess.com</dt>
                <dd style={{ margin: 0 }} className="num">
                  {imported.map(([k, v]) => `${k[0]!.toUpperCase() + k.slice(1)} ${v}`).join(', ')}
                </dd>
              </div>
            )}
            {recent.length > 0 && (
              <div className="row between">
                <dt>
                  Last {recent.length} {recent.length === 1 ? 'game' : 'games'}
                </dt>
                <dd style={{ margin: 0 }} className="num">
                  {tally('win')} won, {tally('draw')} drawn, {tally('loss')} lost
                </dd>
              </div>
            )}
          </dl>
        </div>
      </div>

      {games.length > 0 && (
        <div className="cols">
          <section>
            <div className="row between">
              <h2>Recent games</h2>
              <Link to="/games">All games</Link>
            </div>
            <ul className="list" style={{ marginTop: '0.5rem' }}>
              {games.slice(0, 5).map((g) => {
                const an = analyses.find((a) => a.gameId === g.id);
                const acc = an && g.playerColor ? an.accuracy[g.playerColor] : null;
                const r = resultFor(g);
                return (
                  <li key={g.id}>
                    <Link
                      to={`/games/${g.id}`}
                      className="row between"
                      style={{ padding: '0.7rem 0', color: 'inherit', textDecoration: 'none' }}
                    >
                      <span className="grow">
                        <span className={r === 'win' ? 'good' : r === 'loss' ? 'bad' : 'dim'}>
                          {r === 'win' ? 'Won' : r === 'loss' ? 'Lost' : r === 'draw' ? 'Drew' : 'Game'}
                        </span>{' '}
                        against {g.playerColor ? opponentOf(g) : `${g.white} and ${g.black}`}
                        <span className="small dim" style={{ display: 'block' }}>
                          {g.opening?.name ?? ago(g.playedAt)}
                        </span>
                      </span>
                      <span className="num dim">
                        {acc != null ? `${Math.round(acc)}% accuracy` : an ? '' : 'Not analysed'}
                      </span>
                      <ArrowRight size={16} aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="stack">
            <h2>What to work on</h2>
            {weakness ? (
              <>
                <p>
                  <strong>{SKILLS[weakness.skill].name}</strong> costs you about{' '}
                  <span className="num">{weakness.costPerGame.toFixed(2)}</span> points a game, more than
                  anything else we can measure.
                </p>
                <p className="dim small">
                  Based on {weakness.opportunities} chances in {weakness.games} games.{' '}
                  <Link to="/dna">See the evidence</Link>
                </p>
                <Link
                  className="btn"
                  style={{ alignSelf: 'flex-start' }}
                  to={`/training?focus=${weakness.skill}`}
                >
                  Train this
                </Link>
              </>
            ) : (
              <p className="dim">
                Three analysed games are the minimum before we name a weakness. You have {analyses.length}.
              </p>
            )}
            {due > 0 && (
              <p>
                <Link to="/training">
                  {due} {due === 1 ? 'exercise is' : 'exercises are'} due for review
                </Link>
              </p>
            )}
            {rating.history.length >= 3 && (
              <>
                <h3>Sparring strength over time</h3>
                <RatingChart points={rating.history} />
              </>
            )}
          </section>
        </div>
      )}
    </Page>
  );
}
