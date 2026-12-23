import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createProfile } from '@/app/store';
import { Board } from '@/components/Board';
import { Mascot } from '@/components/Mascot';
import { Choices, MultiChoices } from '@/components/ui';
import { COACHES } from '@/core/coaching/coach';
import { SKILLS } from '@/core/player-model/evidence';
import { usernameSchema } from '@/services/chesscom/client';
import { FORK_FEN } from '@/data/lessons';
import { t } from '@/i18n';
import type { CoachStyle, ExperienceLevel, SkillId, TimeClass } from '@/types';

export const GOALS: SkillId[] = [
  'material',
  'tactics',
  'threats',
  'calculation',
  'opening',
  'defense',
  'endgame',
  'conversion',
  'time',
];
export const LEVELS: { value: ExperienceLevel; label: string }[] = [
  { value: 'new', label: 'New to chess' },
  { value: 'casual', label: 'Casual' },
  { value: 'club', label: 'Club player' },
  { value: 'strong', label: 'Advanced' },
  { value: 'expert', label: 'Expert' },
];

const FORK = 'd5c7';

export function Onboarding() {
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [fen, setFen] = useState(FORK_FEN);
  const [result, setResult] = useState<'none' | 'fork' | 'other'>('none');
  const [name, setName] = useState('');
  const [user, setUser] = useState('');
  const [rating, setRating] = useState('');
  const [experience, setExperience] = useState<ExperienceLevel>('casual');
  const [goals, setGoals] = useState<SkillId[]>([]);
  const [coachStyle, setCoach] = useState<CoachStyle>('friendly');
  const [minutes, setMinutes] = useState(10);
  const [times, setTimes] = useState<TimeClass[]>([]);
  const [error, setError] = useState('');

  const finish = async (importNext: boolean) => {
    if (user.trim() && !usernameSchema.safeParse(user).success)
      return setError('That does not look like a Chess.com username. Use letters, digits, - and _ only.');
    const r = Number(rating);
    if (rating && !(r >= 100 && r <= 3300))
      return setError('Enter a rating between 100 and 3300, or leave it empty.');
    await createProfile({
      name: name.trim() || user.trim() || 'Guest',
      chesscomUsername: user.trim() || undefined,
      selfRating: r || undefined,
      experience,
      goals,
      coachStyle,
      sessionMinutes: minutes,
      timeControls: times,
    });
    nav(importNext ? '/games?import=1' : '/');
  };

  if (step === 0)
    return (
      <main>
        <div className="page">
          <div className="row" style={{ marginBottom: '2rem' }}>
            <Mascot size={44} />
            <strong style={{ font: '700 1.25rem var(--display)' }}>Fork Ur Queen</strong>
          </div>
          <div className="play" style={{ alignItems: 'center' }}>
            <div className="board-col">
              <Board
                fen={fen}
                movable={result === 'none' ? 'w' : null}
                arrows={
                  result === 'fork'
                    ? [
                        { from: 'c7', to: 'e8', tone: 'good' },
                        { from: 'c7', to: 'a8', tone: 'good' },
                      ]
                    : []
                }
                lastMove={result === 'none' ? null : FORK}
                onMove={(uci) => {
                  if (uci === FORK) {
                    setFen('r3k2r/ppN2ppp/6q1/4n3/4P3/8/PPP2PPP/R2QR1K1 b kq - 0 1');
                    setResult('fork');
                  } else setResult('other');
                }}
              />
            </div>
            <div className="stack side" style={{ '--gap': '1.25rem' } as React.CSSProperties}>
              <h1 style={{ fontSize: 'clamp(2rem, 4vw, 3rem)', lineHeight: 1.05 }}>{t.tagline}</h1>
              <p aria-live="polite">
                {result === 'none' &&
                  'Your move, White. One knight jump attacks two things at once. Can you find it?'}
                {result === 'fork' &&
                  'Knight takes c7, check. King and rook are both hit, and only one can run. That is a fork, and it is what this place teaches you to see.'}
                {result === 'other' &&
                  'Playable, but the knight had better. Look at c7: from there it hits the king and the rook together.'}
              </p>
              {result === 'other' && (
                <button
                  className="btn"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => {
                    setFen(FORK_FEN);
                    setResult('none');
                  }}
                >
                  Try again
                </button>
              )}
              <p className="dim">
                Bring your finished games, spar with opponents near your level, and train on the mistakes you
                really make. It is free, needs no account, and everything stays on this device.
              </p>
              <div className="row">
                <button className="btn primary big" onClick={() => setStep(1)}>
                  Set up my profile
                </button>
                <button className="btn big" onClick={() => void createProfile().then(() => nav('/'))}>
                  Start as guest
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>
    );

  return (
    <main>
      <form
        className="page stack"
        style={{ maxWidth: '42rem', '--gap': '1.5rem' } as React.CSSProperties}
        onSubmit={(e) => {
          e.preventDefault();
          void finish(!!user.trim());
        }}
      >
        <div>
          <h1>Tell us a little about your chess</h1>
          <p className="dim">Everything here is optional and can be changed later in Settings.</p>
        </div>
        <label className="field">
          <span>Your name</span>
          <input
            className="input"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            placeholder="Guest"
          />
        </label>
        <label className="field">
          <span>Chess.com username</span>
          <input
            className="input"
            value={user}
            maxLength={30}
            onChange={(e) => setUser(e.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
          />
          <span className="small dim">
            Used only to fetch your public, completed games. Never your password.
          </span>
        </label>
        <Choices
          label="How would you describe yourself?"
          value={experience}
          onChange={setExperience}
          options={LEVELS}
        />
        <label className="field" style={{ maxWidth: '14rem' }}>
          <span>Approximate rating, if you have one</span>
          <input
            className="input num"
            inputMode="numeric"
            value={rating}
            onChange={(e) => setRating(e.target.value.replace(/\D/g, ''))}
          />
        </label>
        <MultiChoices
          label="What would you like to improve?"
          value={goals}
          onChange={setGoals}
          options={GOALS.map((g) => ({ value: g, label: SKILLS[g].name }))}
        />
        <MultiChoices<TimeClass>
          label="Which games do you usually play?"
          value={times}
          onChange={setTimes}
          options={(['bullet', 'blitz', 'rapid', 'classical', 'daily'] as const).map((v) => ({
            value: v,
            label: v[0]!.toUpperCase() + v.slice(1),
          }))}
        />
        <Choices
          label="Pick a coach"
          value={coachStyle}
          onChange={setCoach}
          options={(Object.keys(COACHES) as CoachStyle[]).map((c) => ({ value: c, label: COACHES[c].name }))}
        />
        <Choices
          label="Training session length"
          value={minutes}
          onChange={setMinutes}
          options={[5, 10, 15, 30].map((m) => ({ value: m, label: `${m} min` }))}
        />
        {error && (
          <p className="bad" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button className="btn primary big" type="submit">
            {user.trim() ? 'Save and import games' : 'Save and start'}
          </button>
          {!user.trim() && (
            <button className="btn big" type="button" onClick={() => void finish(true)}>
              Save and import a PGN
            </button>
          )}
          <button className="btn ghost" type="button" onClick={() => setStep(0)}>
            Back
          </button>
        </div>
      </form>
    </main>
  );
}
