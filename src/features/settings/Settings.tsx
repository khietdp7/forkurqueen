import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { DEFAULT_SETTINGS, createProfile, PERFORMANCE, type Settings as S, useApp } from '@/app/store';
import { Board } from '@/components/Board';
import { agoInline, Choices, download, Modal, MultiChoices, Page } from '@/components/ui';
import { COACHES } from '@/core/coaching/coach';
import { SKILLS } from '@/core/player-model/evidence';
import { GOALS, LEVELS } from '@/features/onboarding/Onboarding';
import { useGames, useProfile } from '@/hooks/data';
import { useSpeech } from '@/hooks/speech';
import { usernameSchema } from '@/services/chesscom/client';
import { exportBackup, importBackup } from '@/services/storage/backup';
import { db } from '@/services/storage/db';
import { deleteProfile } from '@/services/storage/repo';
import { useQueue } from '@/services/runtime';
import type { CoachStyle, ExplanationLevel, PlayerProfile } from '@/types';

type Tab = 'profile' | 'look' | 'engine' | 'data' | 'about';
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export function Settings() {
  const [tab, setTab] = useState<Tab>('profile');
  const profile = useProfile();
  if (!profile) return null;
  return (
    <Page title="Settings">
      <div className="tabs" role="tablist" style={{ marginBottom: '1.75rem' }}>
        {(
          [
            ['profile', 'You and your coach'],
            ['look', 'Appearance'],
            ['engine', 'Engine and sound'],
            ['data', 'Your data'],
            ['about', 'About'],
          ] as [Tab, string][]
        ).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      <div className="stack" style={{ '--gap': '1.75rem', maxWidth: '46rem' } as React.CSSProperties}>
        {tab === 'profile' && <Profile key={profile.id} profile={profile} />}
        {tab === 'look' && <Look />}
        {tab === 'engine' && <EngineSound />}
        {tab === 'data' && <Data profile={profile} />}
        {tab === 'about' && <About />}
      </div>
    </Page>
  );
}

function Profile({ profile }: { profile: PlayerProfile }) {
  const { notify, useProfile: select } = useApp();
  const profiles = useLiveQuery(() => db.profiles.orderBy('createdAt').toArray()) ?? [];
  const [name, setName] = useState(profile.name);
  const [user, setUser] = useState(profile.chesscomUsername ?? '');
  const [aliases, setAliases] = useState(profile.aliases.join(', '));
  const [rating, setRating] = useState(String(profile.selfRating ?? ''));
  const [error, setError] = useState('');
  const patch = (p: Partial<PlayerProfile>) => void db.profiles.update(profile.id, p);
  const save = () => {
    if (user.trim() && !usernameSchema.safeParse(user).success)
      return setError('Chess.com usernames use letters, digits, - and _ only.');
    const r = Number(rating);
    if (rating && !(r >= 100 && r <= 3300))
      return setError('Enter a rating between 100 and 3300, or leave it empty.');
    setError('');
    patch({
      name: name.trim() || 'Guest',
      chesscomUsername: user.trim() || undefined,
      selfRating: r || undefined,
      aliases: aliases
        .split(',')
        .map((a) => a.trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 10),
    });
    notify('Profile saved.');
  };
  return (
    <>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label className="field">
          <span>Name</span>
          <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>Chess.com username</span>
          <input
            className="input"
            value={user}
            maxLength={30}
            autoCapitalize="none"
            autoCorrect="off"
            onChange={(e) => setUser(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Other names you use in PGN files, separated by commas</span>
          <input className="input" value={aliases} onChange={(e) => setAliases(e.target.value)} />
        </label>
        <label className="field" style={{ maxWidth: '14rem' }}>
          <span>Approximate rating</span>
          <input
            className="input num"
            inputMode="numeric"
            value={rating}
            onChange={(e) => setRating(e.target.value.replace(/\D/g, ''))}
          />
        </label>
        {error && (
          <p className="bad" role="alert">
            {error}
          </p>
        )}
        <button className="btn primary" style={{ alignSelf: 'flex-start' }}>
          Save profile
        </button>
      </form>
      <Choices
        label="Your level"
        value={profile.experience}
        onChange={(experience) => patch({ experience })}
        options={LEVELS}
      />
      <Choices<ExplanationLevel>
        label="Explanations"
        value={profile.explanation}
        onChange={(explanation) => patch({ explanation })}
        options={[
          { value: 'beginner', label: 'Plain words' },
          { value: 'intermediate', label: 'With chess terms' },
          { value: 'advanced', label: 'Full detail' },
        ]}
      />
      <div>
        <Choices<CoachStyle>
          label="Coach"
          value={profile.coachStyle}
          onChange={(coachStyle) => patch({ coachStyle })}
          options={(Object.keys(COACHES) as CoachStyle[]).map((c) => ({ value: c, label: COACHES[c].name }))}
        />
        <p className="small dim" style={{ marginTop: '0.4rem' }}>
          {COACHES[profile.coachStyle].note}. The coach changes the tone, never the analysis.
        </p>
      </div>
      <MultiChoices
        label="Goals"
        value={profile.goals}
        onChange={(goals) => patch({ goals })}
        options={GOALS.map((g) => ({ value: g, label: SKILLS[g].name }))}
      />
      <section className="stack">
        <h2>Profiles on this device</h2>
        <ul className="list">
          {profiles.map((p) => (
            <li key={p.id} className="row between" style={{ padding: '0.6rem 0' }}>
              <span>
                {p.name} <span className="small dim">since {agoInline(p.createdAt)}</span>
              </span>
              {p.id === profile.id ? (
                <span className="good small">In use</span>
              ) : (
                <button className="btn" onClick={() => void select(p.id)}>
                  Switch to {p.name}
                </button>
              )}
            </li>
          ))}
        </ul>
        <button
          className="btn"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => void createProfile({ name: `Player ${profiles.length + 1}` })}
        >
          Add a profile
        </button>
      </section>
    </>
  );
}

function Look() {
  const { settings: s, set } = useApp();
  return (
    <div className="cols" style={{ gridTemplateColumns: undefined }}>
      <div className="stack" style={{ '--gap': '1.5rem' } as React.CSSProperties}>
        <Choices<S['theme']>
          label="Theme"
          value={s.theme}
          onChange={(theme) => set({ theme })}
          options={[
            { value: 'dark', label: 'Dark' },
            { value: 'light', label: 'Light' },
            { value: 'contrast', label: 'High contrast' },
          ]}
        />
        <Choices<S['board']>
          label="Board"
          value={s.board}
          onChange={(board) => set({ board })}
          options={(['midnight', 'walnut', 'slate', 'mono'] as const).map((b) => ({
            value: b,
            label: cap(b),
          }))}
        />
        <Choices<S['pieces']>
          label="Pieces"
          value={s.pieces}
          onChange={(pieces) => set({ pieces })}
          options={(['cburnett', 'merida', 'chessnut'] as const).map((b) => ({ value: b, label: cap(b) }))}
        />
        <label className="field">
          <span className="num">Board size, up to {Math.round(s.boardSize * 16)} pixels</span>
          <input
            type="range"
            min={20}
            max={56}
            value={s.boardSize}
            onChange={(e) => set({ boardSize: Number(e.target.value) })}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={s.coordinates}
            onChange={(e) => set({ coordinates: e.target.checked })}
          />{' '}
          Show coordinates
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={s.motion === 'off'}
            onChange={(e) => set({ motion: e.target.checked ? 'off' : 'system' })}
          />{' '}
          Turn off animation
        </label>
      </div>
      <div>
        <Board fen="r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4" />
      </div>
    </div>
  );
}

function EngineSound() {
  const { settings: s, set } = useApp();
  const speech = useSpeech();
  return (
    <>
      <div>
        <Choices<S['performance']>
          label="Performance"
          value={s.performance}
          onChange={(performance) => set({ performance })}
          options={(Object.keys(PERFORMANCE) as S['performance'][]).map((p) => ({
            value: p,
            label: PERFORMANCE[p].name,
          }))}
        />
        <p className="small dim" style={{ marginTop: '0.4rem' }}>
          {PERFORMANCE[s.performance].note}. This affects analysis only, never the strength of your opponents.
        </p>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={s.autoAnalyze}
          onChange={(e) => set({ autoAnalyze: e.target.checked })}
        />{' '}
        Analyse sparring games as soon as they end
      </label>
      <label className="check">
        <input type="checkbox" checked={s.sound} onChange={(e) => set({ sound: e.target.checked })} /> Move
        sounds
      </label>
      <section className="stack">
        <h2>Spoken coaching</h2>
        {speech.supported ? (
          <>
            <label className="field">
              <span className="num">Speed {s.speechRate.toFixed(1)}</span>
              <input
                type="range"
                min={0.6}
                max={1.6}
                step={0.1}
                value={s.speechRate}
                onChange={(e) => set({ speechRate: Number(e.target.value) })}
              />
            </label>
            <label className="field">
              <span className="num">Volume {Math.round(s.speechVolume * 100)}%</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={s.speechVolume}
                onChange={(e) => set({ speechVolume: Number(e.target.value) })}
              />
            </label>
            <button
              className="btn"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => speech.speak('Nxc7+ forks your king and rook.')}
            >
              Hear an example
            </button>
            <p className="small dim">
              Voices come from your browser or system. Some systems process speech online.
            </p>
          </>
        ) : (
          <p className="dim">
            This browser has no speech voices. Everything the coach says is also shown as text.
          </p>
        )}
      </section>
    </>
  );
}

const size = (n: number) =>
  n > 1e9
    ? `${(n / 1e9).toFixed(1)} GB`
    : n > 1e6
      ? `${(n / 1e6).toFixed(1)} MB`
      : `${Math.ceil(n / 1e3)} kB`;

function Data({ profile }: { profile: PlayerProfile }) {
  const { notify, useProfile: select } = useApp();
  const games = useGames() ?? [];
  const cached = useLiveQuery(() => db.evals.count()) ?? 0;
  const [usage, setUsage] = useState<StorageEstimate | null>(null);
  const [error, setError] = useState('');
  const [ask, setAsk] = useState<'profile' | 'all' | null>(null);
  useEffect(
    () =>
      void navigator.storage
        ?.estimate?.()
        .then(setUsage)
        .catch(() => {}),
    [cached],
  );
  const restore = async (f: File | undefined) => {
    if (!f) return;
    setError('');
    try {
      const n = await importBackup(await f.text());
      notify(`Restored ${n.profiles} ${n.profiles === 1 ? 'profile' : 'profiles'} and ${n.games} games.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The backup could not be restored.');
    }
  };
  const remove = async () => {
    useQueue.getState().cancel();
    if (ask === 'all') {
      await db.delete();
      location.hash = '#/';
      return location.reload();
    }
    await deleteProfile(profile.id);
    setAsk(null);
    const next = await db.profiles.orderBy('createdAt').first();
    await select(next?.id ?? null);
  };
  return (
    <>
      <p>
        Everything lives in this browser on this device. Clearing site data erases it, so keep a backup if it
        matters to you.
      </p>
      <section className="stack">
        <h2>Backup</h2>
        <div className="row">
          <button
            className="btn primary"
            onClick={() =>
              void exportBackup().then((t) =>
                download(`fork-ur-queen-${new Date().toISOString().slice(0, 10)}.json`, t),
              )
            }
          >
            Download backup
          </button>
          <label className="btn">
            Restore from file
            <input
              className="vh"
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                void restore(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          <button
            className="btn"
            disabled={!games.length}
            onClick={() =>
              download(
                'fork-ur-queen-games.pgn',
                games.map((g) => g.pgn.trim()).join('\n\n') + '\n',
                'application/x-chess-pgn',
              )
            }
          >
            Download games as PGN
          </button>
        </div>
        {error && (
          <p className="note error" role="alert">
            {error}
          </p>
        )}
        <p className="small dim">
          Restoring adds to what is here. Records that exist in both are replaced by the backup.
        </p>
      </section>
      <section className="stack">
        <h2>Storage</h2>
        <p className="num">
          {usage?.usage !== undefined
            ? `Using ${size(usage.usage)}${usage.quota ? ` of ${size(usage.quota)} available` : ''}. `
            : ''}
          {cached.toLocaleString()} engine results are cached to speed up repeat analysis.
        </p>
        <div className="row">
          <button
            className="btn"
            disabled={!cached}
            onClick={() =>
              void db.evals
                .clear()
                .then(() => notify('Engine cache cleared. Your games and reviews are untouched.'))
            }
          >
            Clear engine cache
          </button>
          <button
            className="btn"
            onClick={() =>
              void navigator.storage
                ?.persist?.()
                .then((ok) =>
                  notify(
                    ok
                      ? 'The browser will keep this data until you remove it.'
                      : 'The browser did not grant permanent storage. Keep a backup.',
                  ),
                )
            }
          >
            Ask the browser to keep my data
          </button>
        </div>
      </section>
      <section className="stack">
        <h2>Delete</h2>
        <div className="row">
          <button className="btn danger" onClick={() => setAsk('profile')}>
            Delete this profile
          </button>
          <button className="btn danger" onClick={() => setAsk('all')}>
            Delete everything
          </button>
        </div>
      </section>
      <Modal
        open={!!ask}
        onClose={() => setAsk(null)}
        title={ask === 'all' ? 'Delete everything?' : `Delete ${profile.name}?`}
      >
        <p>
          {ask === 'all'
            ? 'All profiles, games, reviews and settings on this device are removed.'
            : `This removes ${profile.name} with ${games.length} games and all training progress.`}{' '}
          This cannot be undone.
        </p>
        <div className="row">
          <button className="btn danger" onClick={() => void remove()}>
            {ask === 'all' ? 'Delete everything' : 'Delete profile'}
          </button>
          <button className="btn" onClick={() => setAsk(null)}>
            Keep it
          </button>
        </div>
      </Modal>
    </>
  );
}

function About() {
  const { set } = useApp();
  return (
    <>
      <section className="stack">
        <h2>Fork Ur Queen</h2>
        <p>
          A free chess improvement app that runs entirely on your device. No account, no ads, no tracking, no
          limits.
        </p>
        <p>
          The app contacts a server only when you ask it to import from Chess.com, and then only their public,
          published data service. It is not affiliated with or endorsed by Chess.com.
        </p>
        <p>Never use this app, or any engine, to get help during a game against another person.</p>
        <p>
          Free software under the GNU GPL, version 3 or later, without warranty.{' '}
          <a href="https://github.com/khietdp7/forkurqueen" target="_blank" rel="noreferrer">
            Get the source code
          </a>
          .
        </p>
      </section>
      <section className="stack">
        <h2>How it judges</h2>
        <p>
          Move ratings, accuracy and strength estimates use this app’s own published formulas. They will not
          match numbers from other sites, and opponent strengths have been calibrated by simulation rather
          than against rated players. Skills are estimates from your own games, shown with their uncertainty.
        </p>
      </section>
      <section className="stack">
        <h2>Built with the work of others</h2>
        <ul className="list">
          {[
            ['Stockfish 19 and stockfish.js', 'The analysis engine. GPL-3.0'],
            [
              'Cburnett and Merida pieces',
              'Colin M.L. Burnett and Armando Hernandez Marroquin. GPL-2.0 or later',
            ],
            ['Chessnut pieces', 'Alexis Luengas. Apache-2.0'],
            ['Lichess opening names', 'Public domain, CC0'],
            ['chess.js', 'Move rules. BSD-2-Clause'],
            ['Geist and Gabarito', 'Typefaces. SIL Open Font License'],
          ].map(([a, b]) => (
            <li key={a} style={{ padding: '0.5rem 0' }}>
              <strong>{a}</strong>
              <p className="small dim">{b}</p>
            </li>
          ))}
        </ul>
        <p className="small dim">
          Full notices ship with the source code in THIRD_PARTY_NOTICES.md. The full GPL text is{' '}
          <a href="engine/COPYING.txt">included here</a>.
        </p>
      </section>
      <button
        className="btn"
        style={{ alignSelf: 'flex-start' }}
        onClick={() => set({ ...DEFAULT_SETTINGS })}
      >
        Reset appearance and engine settings
      </button>
    </>
  );
}
