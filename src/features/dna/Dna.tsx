import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { agoInline, Choices, Empty, Page } from '@/components/ui';
import { fenBefore, opponentOf } from '@/core/chess/game';
import {
  assess,
  type Confidence,
  type Perspective,
  PERSPECTIVES,
  type SkillAssessment,
  stageFor,
} from '@/core/player-model/assess';
import { SKILLS } from '@/core/player-model/evidence';
import { tendencies } from '@/core/player-model/style';
import { Board } from '@/components/Board';
import { useGames, useOwned } from '@/hooks/data';
import type { SkillOpportunity, TimeClass } from '@/types';

const CONFIDENCE: Record<Confidence, string> = {
  insufficient: 'Not enough evidence',
  low: 'Low confidence',
  medium: 'Fair confidence',
  high: 'High confidence',
};
const TREND = { up: ['Improving', 'good'], down: ['Slipping', 'bad'], steady: ['Steady', 'dim'] } as const;

export function Dna() {
  const games = useGames();
  const opps = useOwned<SkillOpportunity>('opportunities');
  const [view, setView] = useState<Perspective>('established');
  const [time, setTime] = useState<TimeClass | 'all'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const skills = useMemo(
    () => (opps ? assess(opps, { perspective: view, timeClass: time === 'all' ? undefined : time }) : []),
    [opps, view, time],
  );
  const style = useMemo(() => tendencies(games ?? []), [games]);
  if (!games || !opps) return null;
  const analysed = new Set(opps.map((o) => o.gameId)).size;
  if (!analysed)
    return (
      <Page title="Chess DNA">
        <Empty
          title="Nothing to read yet"
          actions={
            <>
              <Link className="btn primary" to="/sparring">
                Play a game
              </Link>
              <Link className="btn" to="/games?import=1">
                Import games
              </Link>
            </>
          }
        >
          This page is built only from your analysed games. The first few give observations, and real patterns
          start to show after about fifteen.
        </Empty>
      </Page>
    );
  const classes = [...new Set(opps.map((o) => o.timeClass))];
  const enough = skills
    .filter((s) => s.confidence !== 'insufficient')
    .sort((a, b) => b.costPerGame - a.costPerGame);
  const thin = skills.filter((s) => s.confidence === 'insufficient');

  return (
    <Page
      title="Chess DNA"
      intro={`${stageFor(analysed).name}, from ${analysed} analysed ${analysed === 1 ? 'game' : 'games'}`}
    >
      <div className="stack" style={{ marginBottom: '1.5rem' }}>
        <Choices
          label="Perspective"
          hideLabel
          value={view}
          onChange={setView}
          options={(Object.keys(PERSPECTIVES) as Perspective[]).map((p) => ({
            value: p,
            label: PERSPECTIVES[p].name,
          }))}
        />
        <div className="row">
          <p className="dim small">{PERSPECTIVES[view].note}</p>
          {classes.length > 1 && (
            <select
              className="input"
              style={{ width: 'auto' }}
              value={time}
              aria-label="Time control"
              onChange={(e) => setTime(e.target.value as typeof time)}
            >
              <option value="all">All time controls</option>
              {classes.map((c) => (
                <option key={c} value={c}>
                  {c[0]!.toUpperCase() + c.slice(1)}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <section style={{ marginBottom: '2.5rem' }}>
        <h2>Skills, costliest first</h2>
        <p className="dim small">
          The gold mark is your estimated success rate. The band around it is where the true value probably
          lies, and it narrows as you play. Skills are not comparable with each other by rate alone: some
          chances are simply harder.
        </p>
        {!enough.length && (
          <p style={{ padding: '1rem 0' }}>
            No skill has enough evidence from this angle yet. Each one needs several chances across at least
            three games.
          </p>
        )}
        <ul className="list">
          {enough.map((s) => (
            <li key={s.skill}>
              <button
                className="skill"
                aria-expanded={open === s.skill}
                onClick={() => setOpen(open === s.skill ? null : s.skill)}
              >
                <span>
                  <strong>{SKILLS[s.skill].name}</strong>
                  <span className="small dim" style={{ display: 'block' }}>
                    {CONFIDENCE[s.confidence]}
                    {s.trend && (
                      <>
                        , <span className={TREND[s.trend][1]}>{TREND[s.trend][0].toLowerCase()}</span>
                      </>
                    )}
                  </span>
                </span>
                <span
                  className="range"
                  role="img"
                  aria-label={`Success rate about ${Math.round(s.rate * 100)}%, probably between ${Math.round(s.low * 100)}% and ${Math.round(s.high * 100)}%`}
                >
                  <i style={{ left: `${s.low * 100}%`, width: `${(s.high - s.low) * 100}%` }} />
                  <b style={{ left: `${s.rate * 100}%` }} />
                </span>
                <span className="num" style={{ textAlign: 'right' }}>
                  {Math.round(s.low * 100)}–{Math.round(s.high * 100)}%
                  <span className="small dim" style={{ display: 'block' }}>
                    −{s.costPerGame.toFixed(2)} a game
                  </span>
                </span>
              </button>
              {open === s.skill && <Evidence s={s} />}
            </li>
          ))}
        </ul>
        {thin.length > 0 && (
          <p className="dim" style={{ marginTop: '1rem' }}>
            Still gathering evidence:{' '}
            {thin
              .map(
                (s) =>
                  `${SKILLS[s.skill].name.toLowerCase()} (${s.opportunities ? `${s.opportunities} ${s.opportunities === 1 ? 'chance' : 'chances'} in ${s.games} ${s.games === 1 ? 'game' : 'games'}` : 'no chances seen yet'})`,
              )
              .join(', ')}
            .
          </p>
        )}
      </section>

      <section>
        <h2>Habits</h2>
        {style.length ? (
          <>
            <p className="dim small">
              Plain counts from your games. We have no reference population offline, so these are
              descriptions, not verdicts.
            </p>
            <dl className="gallery" style={{ marginTop: '1rem' }}>
              {style.map((t) => (
                <div key={t.id}>
                  <dt className="dim">{t.label}</dt>
                  <dd style={{ margin: 0 }}>
                    <strong style={{ font: '600 1.5rem var(--display)' }} className="num">
                      {t.value}
                    </strong>{' '}
                    <span className="dim">{t.detail}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <p className="dim">Habits need five or more games of at least fifteen moves.</p>
        )}
      </section>
    </Page>
  );
}

function Evidence({ s }: { s: SkillAssessment }) {
  const games = useGames();
  const parts = Object.entries(s.sources).map(
    ([k, v]) =>
      `${v} ${k === 'assisted' ? 'with help' : k === 'competitive' ? 'from imported games' : 'from sparring'}`,
  );
  return (
    <div className="stack" style={{ padding: '0 0 1.25rem' }}>
      <p>{SKILLS[s.skill].means}</p>
      <p className="dim small num">
        {s.successes} of {s.opportunities} chances taken in {s.games} games ({parts.join(', ')}). After
        weighting for source, age and same-game overlap that is worth about {Math.round(s.effectiveN)}{' '}
        independent observations. Latest evidence: {agoInline(s.updatedAt)}. Method version {s.version}.
      </p>
      {s.examples.length > 0 && (
        <>
          <h3>Where it cost you</h3>
          <div className="gallery">
            {s.examples.slice(0, 4).map((e) => {
              const g = games?.find((x) => x.id === e.gameId);
              if (!g) return null;
              const m = g.moves[e.ply - 1]!;
              return (
                <Link key={`${e.gameId}:${e.ply}`} to={`/games/${e.gameId}?ply=${e.ply}`}>
                  <Board
                    fen={fenBefore(g, e.ply)}
                    orientation={g.playerColor ?? 'w'}
                    arrows={[{ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), tone: 'bad' }]}
                  />
                  <p className="small">
                    {m.san} against {opponentOf(g)}
                  </p>
                </Link>
              );
            })}
          </div>
        </>
      )}
      <Link
        className="btn"
        style={{ alignSelf: 'flex-start' }}
        to={`/training?focus=${s.skill === 'time' ? 'calculation' : s.skill}`}
      >
        Train {SKILLS[s.skill].name.toLowerCase()}
      </Link>
    </div>
  );
}
