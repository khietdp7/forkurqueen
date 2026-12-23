import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ago, Choices, Page } from '@/components/ui';
import { assess } from '@/core/player-model/assess';
import { SKILL_IDS, SKILLS } from '@/core/player-model/evidence';
import { buildSession, skillPriorities, targetRating, transferGap } from '@/core/training/plan';
import { loadPuzzles } from '@/core/training/puzzles';
import { isDue } from '@/core/training/srs';
import { useOwned, useProfile, useRating } from '@/hooks/data';
import { db } from '@/services/storage/db';
import type {
  Attempt,
  Difficulty,
  Exercise,
  Pace,
  ReviewState,
  SkillId,
  SkillOpportunity,
  TrainingSession,
} from '@/types';
import { newId, randomSeed } from '@/utils/rng';

const DIFFICULTIES: Difficulty[] = [
  'auto',
  'foundation',
  'beginner',
  'developing',
  'intermediate',
  'advanced',
  'expert',
];
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export function Training() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const profile = useProfile();
  const rating = useRating();
  const opps = useOwned<SkillOpportunity>('opportunities');
  const own = useOwned<Exercise>('exercises');
  const reviews = useOwned<ReviewState>('reviews');
  const attempts = useOwned<Attempt>('attempts');
  const sessions = useOwned<TrainingSession>('sessions');
  const [bank, setBank] = useState<Exercise[] | null>(null);
  const wanted = params.get('focus') as SkillId | null;
  const [focus, setFocus] = useState<SkillId | 'auto'>(
    wanted && SKILL_IDS.includes(wanted) ? wanted : 'auto',
  );
  const [minutes, setMinutes] = useState<number | null>(null);
  const [custom, setCustom] = useState('');
  const [pace, setPace] = useState<Pace | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>('auto');
  useEffect(() => void loadPuzzles().then(setBank), []);

  const model = useMemo(() => {
    if (!profile || !rating || !opps || !own || !reviews || !attempts || !bank) return null;
    const now = Date.now();
    return {
      profile,
      established: assess(opps),
      form: assess(opps, { perspective: 'form' }),
      competitive: assess(opps, { perspective: 'competitive' }),
      exercises: [...own, ...bank],
      reviews,
      attempts: [...attempts].sort((a, b) => a.at - b.at),
      rating: rating.rating,
      now,
    };
  }, [profile, rating, opps, own, reviews, attempts, bank]);
  if (!model || !profile || !sessions) return null;

  const mins = custom
    ? Math.min(180, Math.max(3, Number(custom) || 10))
    : (minutes ?? profile.sessionMinutes);
  const usePace = pace ?? profile.pace;
  const top = skillPriorities(model).slice(0, 3);
  const due = model.reviews.filter((r) => isDue(r, model.now)).length;
  const mistakes = model.exercises.filter(
    (e) => e.origin === 'mistake' && !model.reviews.some((r) => r.exerciseId === e.id),
  ).length;
  const gaps = SKILL_IDS.flatMap(
    (s) =>
      transferGap(
        s,
        model.attempts,
        model.competitive.find((a) => a.skill === s),
      ) ?? [],
  );
  const history = [...sessions].sort((a, b) => b.createdAt - a.createdAt);
  const open = history.find((s) => !s.finishedAt && s.items.some((i) => !i.done));

  const start = async () => {
    const plan = buildSession({
      ...model,
      minutes: mins,
      pace: usePace,
      difficulty,
      focus,
      seed: randomSeed(),
    });
    if (!plan.items.length) return;
    const id = newId();
    await db.profiles.update(profile.id, { sessionMinutes: mins, pace: usePace });
    await db.sessions.add({ id, ...plan });
    nav(`/training/${id}`);
  };

  return (
    <Page
      title="Training"
      intro="A session built from your own mistakes, due reviews and new positions near your level."
    >
      {open && (
        <div className="note gold row between" style={{ marginBottom: '1.5rem' }}>
          <p>
            You have an unfinished session: {open.items.filter((i) => i.done).length} of {open.items.length}{' '}
            done.
          </p>
          <Link className="btn primary" to={`/training/${open.id}`}>
            Continue session
          </Link>
        </div>
      )}
      <div className="cols">
        <form
          className="stack"
          style={{ '--gap': '1.5rem' } as React.CSSProperties}
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <div className="stack" style={{ '--gap': '0.5rem' } as React.CSSProperties}>
            <Choices
              label="How long do you have?"
              value={custom ? 0 : mins}
              onChange={(v) => {
                setCustom('');
                setMinutes(v);
              }}
              options={[5, 10, 15, 30, 45, 60].map((m) => ({ value: m, label: `${m} min` }))}
            />
            <label className="row">
              <span className="dim">or</span>
              <input
                className="input num"
                style={{ width: '5rem' }}
                inputMode="numeric"
                value={custom}
                onChange={(e) => setCustom(e.target.value.replace(/\D/g, '').slice(0, 3))}
                aria-label="Custom length in minutes"
              />
              <span className="dim">minutes</span>
            </label>
          </div>
          <label className="field" style={{ maxWidth: '22rem' }}>
            <span>What should it focus on?</span>
            <select
              className="input"
              value={focus}
              onChange={(e) => setFocus(e.target.value as typeof focus)}
            >
              <option value="auto">Recommended for me</option>
              {SKILL_IDS.filter((s) => s !== 'time').map((s) => (
                <option key={s} value={s}>
                  {SKILLS[s].name}
                </option>
              ))}
            </select>
          </label>
          <Choices
            label="Pace"
            value={usePace}
            onChange={setPace}
            options={(['relaxed', 'balanced', 'intensive', 'competitive'] as Pace[]).map((p) => ({
              value: p,
              label: cap(p),
            }))}
          />
          <Choices
            label="Difficulty"
            value={difficulty}
            onChange={setDifficulty}
            options={DIFFICULTIES.map((d) => ({ value: d, label: d === 'auto' ? 'Match me' : cap(d) }))}
          />
          {difficulty === 'auto' && (
            <p className="small dim num">
              Aiming for exercises around {targetRating(model.rating, model.attempts, 'auto', usePace)}, based
              on your strength and recent answers.
            </p>
          )}
          <button className="btn primary big" style={{ alignSelf: 'flex-start' }}>
            Build my session
          </button>
        </form>
        <aside className="stack" style={{ '--gap': '1.5rem' } as React.CSSProperties}>
          <section>
            <h2>Next up for you</h2>
            <ol className="list">
              {top.map((p) => (
                <li key={p.skill} style={{ padding: '0.7rem 0' }}>
                  <strong>{SKILLS[p.skill].name}</strong>
                  <p className="dim small">{p.reason}</p>
                </li>
              ))}
            </ol>
          </section>
          {due + mistakes > 0 && (
            <p>
              Waiting for you: {due} due {due === 1 ? 'review' : 'reviews'} and {mistakes} new{' '}
              {mistakes === 1 ? 'mistake' : 'mistakes'} from your games.
            </p>
          )}
          {gaps.map((g) => (
            <div className={`note ${g.notable ? 'gold' : ''}`} key={g.skill}>
              <p>
                {SKILLS[g.skill].name}: {Math.round(g.training * 100)}% in exercises,{' '}
                {Math.round(g.games * 100)}% in your imported games.{' '}
                {g.notable
                  ? 'You know it, but it is not showing up in games yet. Play independent sparring games without hints.'
                  : 'Training is carrying over.'}
              </p>
              <p className="small dim">
                Exercises and game positions differ in difficulty, so read this as a hint, not a measurement.
              </p>
            </div>
          ))}
          {history.some((s) => s.finishedAt) && (
            <section>
              <h2>Finished sessions</h2>
              <ul className="list">
                {history
                  .filter((s) => s.finishedAt)
                  .slice(0, 5)
                  .map((s) => (
                    <li key={s.id} className="row between" style={{ padding: '0.5rem 0' }}>
                      <span>
                        {ago(s.createdAt)}, {s.minutes} min
                      </span>
                      <span className="num dim">
                        {s.items.filter((i) => i.done?.correct).length} of {s.items.length} right
                      </span>
                    </li>
                  ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </Page>
  );
}
