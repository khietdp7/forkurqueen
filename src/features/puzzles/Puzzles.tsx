import { Brain, Eye, Flame, Import, Puzzle as PuzzleIcon, Timer } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '@/app/store';
import { Board } from '@/components/Board';
import { Solver } from '@/components/Solver';
import { ago, Choices, Page } from '@/components/ui';
import { parseBoard, PIECE_NAME, toIndex, turnOf } from '@/core/chess/board';
import { lineToSan, numberLine } from '@/core/chess/game';
import { SKILLS } from '@/core/player-model/evidence';
import { threatsAgainst } from '@/core/tactics/motifs';
import { targetRating } from '@/core/training/plan';
import { loadPuzzles, parseLichessCsv } from '@/core/training/puzzles';
import { useOwned, useProfile, useRating } from '@/hooks/data';
import { db } from '@/services/storage/db';
import type { Attempt, Exercise, PlayerProfile, ReviewState } from '@/types';
import { newId } from '@/utils/rng';
import { cue } from '@/utils/sound';

type Mode = 'practice' | 'rush' | 'threat' | 'visualise' | 'mistakes';
const MODES: { id: Mode; name: string; note: string; icon: typeof Eye }[] = [
  {
    id: 'practice',
    name: 'Practice',
    note: 'One at a time, no clock, hints if you want them.',
    icon: PuzzleIcon,
  },
  {
    id: 'mistakes',
    name: 'Your own mistakes',
    note: 'Positions from your games where you went wrong.',
    icon: Flame,
  },
  {
    id: 'threat',
    name: 'Threat vision',
    note: 'Ten positions. Click the piece that is in danger.',
    icon: Eye,
  },
  {
    id: 'visualise',
    name: 'Calculation trainer',
    note: 'Play a line in your head, then find the finish.',
    icon: Brain,
  },
  { id: 'rush', name: 'Timed run', note: 'As many as you can before time runs out.', icon: Timer },
];
const shuffle = <T,>(a: T[]) => {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j]!, r[i]!];
  }
  return r;
};

export function Puzzles() {
  const profile = useProfile();
  const rating = useRating();
  const [params, setParams] = useSearchParams();
  const own = useOwned<Exercise>('exercises');
  const attempts = useOwned<Attempt>('attempts');
  const reviews = useOwned<ReviewState>('reviews');
  const [bank, setBank] = useState<Exercise[] | null>(null);
  const [mode, setMode] = useState<Mode>(params.get('mode') === 'mistakes' ? 'mistakes' : 'practice');
  const [theme, setTheme] = useState('any');
  const [level, setLevel] = useState<'match' | 'easier' | 'harder' | 'any'>('match');
  const [minutes, setMinutes] = useState(3);
  const [run, setRun] = useState<{ queue: Exercise[]; target: number } | null>(null);
  useEffect(() => void loadPuzzles().then(setBank), []);

  const all = useMemo(
    () => [...(bank ?? []), ...(own ?? []).filter((e) => e.origin === 'import')],
    [bank, own],
  );
  const themes = useMemo(() => {
    const n = new Map<string, number>();
    all.forEach((e) => e.themes.forEach((t) => n.set(t, (n.get(t) ?? 0) + 1)));
    return [...n].filter(([, c]) => c >= 3).sort((a, b) => a[0].localeCompare(b[0]));
  }, [all]);
  const byTime = useMemo(() => [...(attempts ?? [])].sort((a, b) => a.at - b.at), [attempts]);
  const target = rating
    ? targetRating(rating.rating, byTime, 'auto', 'balanced') +
      (level === 'easier' ? -250 : level === 'harder' ? 250 : 0)
    : 900;

  const pool = useCallback((): Exercise[] => {
    const mine = (own ?? []).filter((e) => e.origin === 'mistake');
    if (mode === 'mistakes') {
      const due = new Map(reviews?.map((r) => [r.exerciseId, r.dueAt]));
      return [...mine].sort(
        (a, b) => (due.get(a.id) ?? 0) - (due.get(b.id) ?? 0) || b.createdAt - a.createdAt,
      );
    }
    if (mode === 'threat')
      return shuffle(
        [...all, ...mine].filter((e) =>
          threatsAgainst(e.fen, turnOf(e.fen)).some((t) => t.kind === 'capture' && t.gain >= 1),
        ),
      ).slice(0, 10);
    if (mode === 'visualise')
      return shuffle(all.filter((e) => e.solution.length >= 3)).sort(
        (a, b) => a.solution.length - b.solution.length || a.rating - b.rating,
      );
    const last = new Map(byTime.map((a) => [a.exerciseId, a.at]));
    const fit = all.filter((e) => theme === 'any' || e.themes.includes(theme));
    if (mode === 'rush')
      return shuffle(fit).sort((a, b) => Math.floor(a.rating / 150) - Math.floor(b.rating / 150));
    // Unseen first, then longest ago; within each group the closest to the target level.
    return shuffle(fit).sort((a, b) => {
      const [sa, sb] = [last.get(a.id) ?? 0, last.get(b.id) ?? 0];
      if (!sa !== !sb) return sa ? 1 : -1;
      if (sa && sb) return sa - sb;
      return level === 'any'
        ? 0
        : Math.floor(Math.abs(a.rating - target) / 80) - Math.floor(Math.abs(b.rating - target) / 80);
    });
  }, [all, own, mode, theme, level, target, reviews, byTime]);

  if (!profile || !rating || !bank || !own || !attempts || !reviews) return null;
  const leave = () => {
    setRun(null);
    if (params.size) setParams({}, { replace: true });
  };
  if (run) {
    if (mode === 'rush') return <Rush queue={run.queue} minutes={minutes} profile={profile} onExit={leave} />;
    if (mode === 'threat') return <ThreatVision queue={run.queue} profile={profile} onExit={leave} />;
    if (mode === 'visualise') return <Visualise queue={run.queue} profile={profile} onExit={leave} />;
    return (
      <Practice
        queue={run.queue}
        profile={profile}
        labelled={theme !== 'any'}
        onExit={leave}
        title={mode === 'mistakes' ? 'Your own mistakes' : 'Practice'}
      />
    );
  }
  const count = pool().length;
  const recent = byTime.slice(-8).reverse();
  const week = byTime.filter((a) => a.at > Date.now() - 7 * 86_400_000);

  return (
    <Page
      title="Puzzles"
      intro="Misses are useful here. They come back when you are ready, and nothing resets."
    >
      <div className="cols">
        <form
          className="stack"
          style={{ '--gap': '1.5rem' } as React.CSSProperties}
          onSubmit={(e) => {
            e.preventDefault();
            setRun({ queue: pool(), target });
          }}
        >
          <fieldset>
            <legend className="vh">Mode</legend>
            <div className="mode-list">
              {MODES.map(({ id, name, note, icon: Icon }) => (
                <label className="mode" key={id}>
                  <input type="radio" name="mode" checked={mode === id} onChange={() => setMode(id)} />
                  <Icon size={22} aria-hidden />
                  <strong>{name}</strong>
                  <span className="dim">{note}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {(mode === 'practice' || mode === 'rush') && (
            <label className="field" style={{ maxWidth: '20rem' }}>
              <span>Theme</span>
              <select className="input" value={theme} onChange={(e) => setTheme(e.target.value)}>
                <option value="any">Mixed, without telling me</option>
                {themes.map(([t, n]) => (
                  <option key={t} value={t}>
                    {t[0]!.toUpperCase() + t.slice(1)} ({n})
                  </option>
                ))}
              </select>
              {theme !== 'any' && (
                <span className="small dim">
                  Knowing the theme makes a puzzle easier, so mixed practice is closer to a real game.
                </span>
              )}
            </label>
          )}
          {mode === 'practice' && (
            <Choices
              label="Difficulty"
              value={level}
              onChange={setLevel}
              options={[
                { value: 'easier', label: 'Easier' },
                { value: 'match', label: 'Match me' },
                { value: 'harder', label: 'Harder' },
                { value: 'any', label: 'Anything' },
              ]}
            />
          )}
          {mode === 'rush' && (
            <Choices
              label="Time"
              value={minutes}
              onChange={setMinutes}
              options={[1, 3, 5, 10].map((v) => ({ value: v, label: `${v} min` }))}
            />
          )}
          {mode === 'mistakes' && !count && (
            <p className="note">
              Nothing here yet. Mistakes from analysed games show up when there is one clearly better move to
              find.
            </p>
          )}
          <button className="btn primary big" disabled={!count} style={{ alignSelf: 'flex-start' }}>
            Start solving
          </button>
        </form>
        <aside className="stack" style={{ '--gap': '1.5rem' } as React.CSSProperties}>
          <section>
            <h2>This week</h2>
            <p>
              {week.length
                ? `${week.filter((a) => a.correct && !a.hints).length} of ${week.length} solved on your own.`
                : 'No puzzles yet this week.'}
            </p>
            {recent.length > 0 && (
              <ul className="list">
                {recent.map((a) => (
                  <li key={a.id} className="row between" style={{ padding: '0.45rem 0' }}>
                    <span>
                      {SKILLS[a.skill].name} <span className="dim small num">{a.rating}</span>
                    </span>
                    <span className={a.correct ? (a.hints ? 'warn' : 'good') : 'bad'}>
                      {a.correct ? (a.hints ? 'With a hint' : 'Solved') : 'Missed'}
                      <span className="dim small">, {ago(a.at).toLowerCase()}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <ImportPuzzles profile={profile} imported={own.filter((e) => e.origin === 'import').length} />
          <p className="small dim">
            {bank.length} original positions come with the app, each checked by the engine for a single clear
            answer. Their difficulty numbers are estimates.
          </p>
        </aside>
      </div>
    </Page>
  );
}

function ImportPuzzles({ profile, imported }: { profile: PlayerProfile; imported: number }) {
  const notify = useApp((s) => s.notify);
  const [busy, setBusy] = useState(false);
  const load = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      // The public file is several hundred megabytes: read only the first part.
      const { exercises, rejected } = parseLichessCsv(await f.slice(0, 2_000_000).text(), profile.id);
      await db.exercises.bulkPut(exercises);
      notify(
        exercises.length
          ? `Added ${exercises.length} puzzles${rejected ? `, skipped ${rejected} unreadable rows` : ''}.`
          : 'No puzzles found in that file.',
      );
    } catch {
      notify('That file could not be read.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <details>
      <summary style={{ cursor: 'pointer' }}>Add more puzzles</summary>
      <div className="stack" style={{ marginTop: '0.75rem', alignItems: 'flex-start' }}>
        <p className="dim small">
          Choose an unpacked CSV from the free Lichess puzzle database (database.lichess.org, public domain).
          The first 2,000 valid rows are added. The file stays on this device.
        </p>
        <label className="btn">
          <Import size={16} aria-hidden /> {busy ? 'Reading…' : 'Choose CSV file'}
          <input
            className="vh"
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={(e) => {
              void load(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        {imported > 0 && (
          <p className="small">
            {imported} imported puzzles.{' '}
            <button
              className="btn ghost"
              onClick={() =>
                void db.exercises
                  .where('profileId')
                  .equals(profile.id)
                  .filter((e) => e.origin === 'import')
                  .delete()
              }
            >
              Remove them
            </button>
          </p>
        )}
      </div>
    </details>
  );
}

const Leave = ({ onExit, text = 'End session' }: { onExit: () => void; text?: string }) => (
  <button className="btn ghost" onClick={onExit}>
    {text}
  </button>
);

function Practice({
  queue,
  profile,
  labelled,
  title,
  onExit,
}: {
  queue: Exercise[];
  profile: PlayerProfile;
  labelled: boolean;
  title: string;
  onExit: () => void;
}) {
  const [i, setI] = useState(0);
  const [right, setRight] = useState(0);
  const ex = queue[i];
  if (!ex)
    return (
      <Done
        title="That was all of them"
        text={`${right} of ${queue.length} solved without help.`}
        onExit={onExit}
        returns
      />
    );
  return (
    <Page
      title={title}
      intro={i ? `${right} of ${i} solved without help` : undefined}
      actions={<Leave onExit={onExit} />}
      bare
    >
      <Solver
        key={ex.id}
        exercise={ex}
        profileId={profile.id}
        labelled={labelled}
        onResult={(r) => r.correct && !r.hints && setRight(right + 1)}
        onNext={() => setI(i + 1)}
        nextLabel="Next puzzle"
      />
    </Page>
  );
}

function Rush({
  queue,
  minutes,
  profile,
  onExit,
}: {
  queue: Exercise[];
  minutes: number;
  profile: PlayerProfile;
  onExit: () => void;
}) {
  const end = useRef(Date.now() + minutes * 60_000);
  const [now, setNow] = useState(Date.now());
  const [i, setI] = useState(0);
  const [score, setScore] = useState({ right: 0, wrong: 0 });
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, end.current - now);
  const ex = queue[i];
  if (!left || !ex)
    return (
      <Done
        title={left ? 'You ran out of puzzles' : 'Time'}
        text={`${score.right} solved, ${score.wrong} missed in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`}
        onExit={onExit}
        returns
      />
    );
  const s = Math.ceil(left / 1000);
  return (
    <Page title="Timed run" actions={<Leave onExit={onExit} />} bare>
      <Solver
        key={ex.id}
        exercise={ex}
        profileId={profile.id}
        onResult={(r) =>
          setScore((x) =>
            r.correct && !r.hints ? { ...x, right: x.right + 1 } : { ...x, wrong: x.wrong + 1 },
          )
        }
        onNext={() => setI(i + 1)}
        nextLabel="Next"
        header={
          <div className="row between">
            <span className={`clock ${s < 20 ? 'low' : 'running'}`} role="timer" style={{ marginLeft: 0 }}>
              {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
            </span>
            <span className="num">
              {score.right} solved, {score.wrong} missed
            </span>
          </div>
        }
      />
    </Page>
  );
}

const log = (
  profileId: string,
  e: Exercise,
  skill: 'threats' | 'calculation',
  correct: boolean,
  hints: number,
  ms: number,
) =>
  db.attempts.add({
    id: newId(),
    profileId,
    exerciseId: e.id,
    skill,
    themes: e.themes,
    rating: skill === 'threats' ? 800 : e.rating,
    correct,
    hints,
    ms,
    at: Date.now(),
    labelled: true,
  } satisfies Attempt);

function ThreatVision({
  queue,
  profile,
  onExit,
}: {
  queue: Exercise[];
  profile: PlayerProfile;
  onExit: () => void;
}) {
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [right, setRight] = useState(0);
  const started = useRef(Date.now());
  const ex = queue[i];
  const side = ex ? turnOf(ex.fen) : 'w';
  const threats = useMemo(
    () => (ex ? threatsAgainst(ex.fen, side).filter((t) => t.kind === 'capture' && t.gain >= 1) : []),
    [ex, side],
  );
  if (!ex)
    return (
      <Done title="Round finished" text={`${right} of ${queue.length} threats spotted.`} onExit={onExit} />
    );
  const hit = threats.find((t) => t.square === picked);
  const pick = (sq: string) => {
    if (picked) return;
    const ok = threats.some((t) => t.square === sq);
    setPicked(sq);
    if (ok) setRight(right + 1);
    cue(ok ? 'good' : 'bad');
    void log(profile.id, ex, 'threats', ok, 0, Date.now() - started.current);
  };
  const next = () => {
    setPicked(null);
    setI(i + 1);
    started.current = Date.now();
  };
  const show = hit ?? threats[0]!;
  const marks = picked
    ? {
        ...(hit ? {} : { [picked]: 'info' as const }),
        ...Object.fromEntries(threats.map((t) => [t.square, 'bad' as const])),
      }
    : {};
  return (
    <Page
      title="Threat vision"
      intro={`Position ${i + 1} of ${queue.length}`}
      actions={<Leave onExit={onExit} />}
      bare
    >
      <div className="play">
        <div className="board-col">
          <Board
            fen={ex.fen}
            orientation={side}
            onPick={picked ? undefined : pick}
            marks={marks}
            arrows={
              picked
                ? threats.flatMap((t) =>
                    t.move
                      ? [{ from: t.move.slice(0, 2), to: t.move.slice(2, 4), tone: 'bad' as const }]
                      : [],
                  )
                : []
            }
          />
        </div>
        <div className="side">
          <div className="panel stack" aria-live="polite">
            {picked ? (
              <>
                <h2>{hit ? 'Spotted' : 'Missed it'}</h2>
                <p>
                  The {show.piece} on {show.square} can be taken
                  {show.move ? ` from ${show.move.slice(0, 2)}` : ''}, and you would come out behind in the
                  exchange.
                </p>
                {threats.length > 1 && (
                  <p className="dim">
                    It was not the only one: also{' '}
                    {threats
                      .filter((t) => t !== show)
                      .map((t) => `${t.piece} on ${t.square}`)
                      .join(', ')}
                    .
                  </p>
                )}
                <button className="btn primary" autoFocus style={{ alignSelf: 'flex-start' }} onClick={next}>
                  {i + 1 < queue.length ? 'Next position' : 'Finish'}
                </button>
              </>
            ) : (
              <>
                <h2>You are {side === 'w' ? 'White' : 'Black'}. What is in danger?</h2>
                <p className="dim">Click the piece of yours that your opponent could win right now.</p>
              </>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
}

function Visualise({
  queue,
  profile,
  onExit,
}: {
  queue: Exercise[];
  profile: PlayerProfile;
  onExit: () => void;
}) {
  const [i, setI] = useState(0);
  const [from, setFrom] = useState<string | null>(null);
  const [state, setState] = useState<'ask' | 'right' | 'wrong'>('ask');
  const [right, setRight] = useState(0);
  const started = useRef(Date.now());
  const ex = queue[i];
  if (!ex)
    return (
      <Done
        title="Round finished"
        text={`${right} of ${queue.length} lines seen through to the end.`}
        onExit={onExit}
      />
    );
  const side = turnOf(ex.fen);
  // Two half-moves to hold in the head, with the solver's next move as the question.
  const san = lineToSan(ex.fen, ex.solution);
  const answer = ex.solution[2]!;
  const pick = (sq: string) => {
    if (state !== 'ask') return;
    if (!from) return setFrom(sq);
    if (from === sq) return setFrom(null);
    const ok = from + sq === answer.slice(0, 4);
    setState(ok ? 'right' : 'wrong');
    if (ok) setRight(right + 1);
    cue(ok ? 'good' : 'bad');
    void log(profile.id, ex, 'calculation', ok, 0, Date.now() - started.current);
  };
  const next = () => {
    setI(i + 1);
    setFrom(null);
    setState('ask');
    started.current = Date.now();
  };
  const piece = from ? parseBoard(ex.fen)[toIndex(from)] : null;
  return (
    <Page
      title="Calculation trainer"
      intro={i ? `${right} of ${i} right` : undefined}
      actions={<Leave onExit={onExit} />}
      bare
    >
      <div className="play">
        <div className="board-col">
          <Board
            fen={ex.fen}
            orientation={side}
            onPick={state === 'ask' ? pick : undefined}
            marks={from && state === 'ask' ? { [from]: 'info' } : {}}
            arrows={
              state === 'ask' ? [] : [{ from: answer.slice(0, 2), to: answer.slice(2, 4), tone: 'good' }]
            }
          />
        </div>
        <div className="side">
          <div className="panel stack" aria-live="polite">
            <p>Play these moves in your head. The board will not move.</p>
            <p className="num" style={{ font: '600 1.5rem/1.3 var(--display)' }}>
              {numberLine(ex.fen, san.slice(0, 2))}
            </p>
            {state === 'ask' ? (
              <p>
                What does {side === 'w' ? 'White' : 'Black'} play now?{' '}
                {from ? (
                  <>
                    From <strong>{from}</strong>
                    {piece ? ` (${PIECE_NAME[piece.type]})` : ''} to…
                  </>
                ) : (
                  'Click the square the piece leaves, then where it lands.'
                )}
              </p>
            ) : (
              <>
                <h2>{state === 'right' ? 'You saw it' : 'Not quite'}</h2>
                <p className="num">{numberLine(ex.fen, san)}</p>
                <button className="btn primary" autoFocus style={{ alignSelf: 'flex-start' }} onClick={next}>
                  Next line
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
}

function Done({
  title,
  text,
  onExit,
  returns,
}: {
  title: string;
  text: string;
  onExit: () => void;
  returns?: boolean;
}) {
  return (
    <Page title={title}>
      <div className="stack" style={{ alignItems: 'flex-start' }}>
        <p>{text}</p>
        {returns && (
          <p className="dim">Anything you missed is scheduled to come back in a training session.</p>
        )}
        <button className="btn primary" onClick={onExit}>
          Back to puzzles
        </button>
      </div>
    </Page>
  );
}
