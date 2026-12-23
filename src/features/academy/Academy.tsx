import { Chess } from 'chess.js';
import { ArrowRight, Check } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Board, type BoardProps } from '@/components/Board';
import { Page } from '@/components/ui';
import { turnOf } from '@/core/chess/board';
import { playUci } from '@/core/chess/game';
import { SKILLS } from '@/core/player-model/evidence';
import { type Lesson, LESSONS, stepFen } from '@/data/lessons';
import { useProfile } from '@/hooks/data';
import { db } from '@/services/storage/db';
import type { PlayerProfile } from '@/types';
import { cue } from '@/utils/sound';

export function Academy() {
  const profile = useProfile();
  const [params, setParams] = useSearchParams();
  if (!profile) return null;
  const lesson = LESSONS.find((l) => l.id === params.get('lesson'));
  if (lesson) {
    const next = LESSONS[LESSONS.indexOf(lesson) + 1];
    return (
      <LessonView
        key={lesson.id}
        lesson={lesson}
        profile={profile}
        onExit={() => setParams({})}
        onNext={next ? () => setParams({ lesson: next.id }) : undefined}
      />
    );
  }
  const done = new Set(profile.lessons);
  return (
    <Page title="Academy" intro="Short lessons you play rather than read. Each takes about three minutes.">
      <div className="stack" style={{ '--gap': '2rem', maxWidth: '46rem' } as React.CSSProperties}>
        {(['First steps', 'Building up', 'Sharper'] as const).map((level) => (
          <section key={level}>
            <h2>{level}</h2>
            <ul className="list">
              {LESSONS.filter((l) => l.level === level).map((l) => (
                <li key={l.id} className="row between" style={{ padding: '0.9rem 0' }}>
                  <div>
                    <strong>{l.title}</strong>
                    <p className="dim">{l.about}</p>
                  </div>
                  <button
                    className="btn"
                    onClick={() => setParams({ lesson: l.id })}
                    aria-label={`${done.has(l.id) ? 'Repeat' : 'Start'} ${l.title}`}
                  >
                    {done.has(l.id) ? (
                      <>
                        <Check size={16} className="good" /> Repeat
                      </>
                    ) : (
                      'Start'
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Page>
  );
}

function LessonView({
  lesson,
  profile,
  onExit,
  onNext,
}: {
  lesson: Lesson;
  profile: PlayerProfile;
  onExit: () => void;
  onNext?: () => void;
}) {
  const [i, setI] = useState(0);
  const step = lesson.steps[i];
  const start = useMemo(() => (step ? stepFen(step) : ''), [step]);
  const [fen, setFen] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const [state, setState] = useState<'ask' | 'right' | 'wrong'>('ask');
  const [hint, setHint] = useState(false);
  if (!step)
    return (
      <Page title={lesson.title}>
        <div className="stack" style={{ alignItems: 'flex-start', maxWidth: '40rem' }}>
          <p style={{ font: '600 1.375rem/1.35 var(--display)' }}>{lesson.remember}</p>
          <p className="dim">Now see whether it holds in positions that do not announce themselves.</p>
          <div className="row">
            <Link className="btn primary" to={`/training?focus=${lesson.skill}`}>
              Train {SKILLS[lesson.skill].name.toLowerCase()}
            </Link>
            {onNext && (
              <button className="btn" onClick={onNext}>
                Next lesson
              </button>
            )}
            <button className="btn ghost" onClick={onExit}>
              All lessons
            </button>
          </div>
        </div>
      </Page>
    );
  const side = turnOf(start);
  const reset = () => {
    setFen(null);
    setLast(null);
    setState('ask');
  };
  const next = () => {
    reset();
    setHint(false);
    setI(i + 1);
    if (i + 1 === lesson.steps.length && !profile.lessons?.includes(lesson.id))
      void db.profiles.update(profile.id, { lessons: [...(profile.lessons ?? []), lesson.id] });
  };
  const arrows: BoardProps['arrows'] =
    state === 'ask' ? step.arrows?.map(([from, to, tone]) => ({ from, to, tone })) : [];
  return (
    <Page
      title={lesson.title}
      intro={`Position ${i + 1} of ${lesson.steps.length}`}
      actions={
        <button className="btn ghost" onClick={onExit}>
          Leave lesson
        </button>
      }
      bare
    >
      <div className="play">
        <div className="board-col">
          <Board
            fen={fen ?? start}
            orientation={side}
            movable={state === 'ask' && step.ask ? side : null}
            arrows={arrows}
            marks={
              state === 'ask'
                ? step.marks
                : last
                  ? { [last.slice(2, 4)]: state === 'right' ? 'good' : 'bad' }
                  : {}
            }
            lastMove={last}
            onMove={(uci, san) => {
              const c = new Chess(start);
              playUci(c, uci);
              setFen(c.fen());
              setLast(uci);
              const ok = !!step.ask?.answers.includes(san);
              setState(ok ? 'right' : 'wrong');
              cue(ok ? 'good' : 'bad');
            }}
          />
        </div>
        <div className="side stack" style={{ '--gap': '1.25rem' } as React.CSSProperties}>
          <p style={{ fontSize: '1.0625rem' }}>{step.say}</p>
          <div className="panel stack" aria-live="polite">
            {state === 'ask' && step.ask && (
              <>
                <h2>{step.ask.prompt}</h2>
                {hint ? (
                  <p>{step.ask.hint}</p>
                ) : (
                  <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setHint(true)}>
                    Hint
                  </button>
                )}
              </>
            )}
            {state === 'wrong' && step.ask && (
              <>
                <h2>There is something better</h2>
                <p>{step.ask.hint}</p>
                <button className="btn primary" autoFocus style={{ alignSelf: 'flex-start' }} onClick={reset}>
                  Try again
                </button>
              </>
            )}
            {state === 'right' && step.ask && (
              <>
                <h2>Yes</h2>
                <p>{step.ask.right}</p>
                <button className="btn primary" autoFocus style={{ alignSelf: 'flex-start' }} onClick={next}>
                  {i + 1 < lesson.steps.length ? 'Continue' : 'Finish lesson'} <ArrowRight size={16} />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
}
