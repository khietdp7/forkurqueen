import { Compass, Crosshair, Dices, LifeBuoy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Choices, Page, RatingChart } from '@/components/ui';
import { generateOpponent } from '@/core/matchmaking/match';
import { ARCHETYPE_IDS, ARCHETYPES } from '@/core/opponents/archetypes';
import { MAX_ELO, MIN_ELO } from '@/core/opponents/strength';
import { assess, rankWeaknesses } from '@/core/player-model/assess';
import { SKILLS } from '@/core/player-model/evidence';
import { useGames, useOwned, useProfile, useRating } from '@/hooks/data';
import { db } from '@/services/storage/db';
import type { ArchetypeId, Color, GameSource, SkillId, SkillOpportunity } from '@/types';
import { randomSeed } from '@/utils/rng';
import { type Coaching, useSession } from './session';

type Mode = 'random' | 'diagnostic' | 'adaptive' | 'guided';
const MODES: { id: Mode; name: string; note: string; icon: typeof Dices }[] = [
  {
    id: 'random',
    name: 'Random opponent',
    note: 'Someone new near your level. No help during the game.',
    icon: Dices,
  },
  {
    id: 'diagnostic',
    name: 'Diagnostic series',
    note: 'Five varied games that pin down your level.',
    icon: Compass,
  },
  {
    id: 'adaptive',
    name: 'Target a weakness',
    note: 'An opponent whose style tests what costs you most.',
    icon: Crosshair,
  },
  { id: 'guided', name: 'Guided game', note: 'Hints, warnings and takebacks. Never rated.', icon: LifeBuoy },
];
export const CONTROLS = [
  { value: 'none', label: 'No clock', baseMs: null, incMs: 0 },
  { value: '3+2', label: '3 min + 2', baseMs: 180_000, incMs: 2000 },
  { value: '5+0', label: '5 min', baseMs: 300_000, incMs: 0 },
  { value: '10+0', label: '10 min', baseMs: 600_000, incMs: 0 },
  { value: '15+10', label: '15 min + 10', baseMs: 900_000, incMs: 10_000 },
];
const TESTS: Record<SkillId, ArchetypeId[]> = {
  tactics: ['opportunist', 'gambiteer'],
  threats: ['attacker', 'opportunist'],
  material: ['opportunist', 'attacker'],
  calculation: ['counter', 'strategist'],
  'king-safety': ['attacker', 'gambiteer'],
  opening: ['theorist', 'gambiteer'],
  defense: ['attacker', 'counter'],
  conversion: ['defender', 'finisher'],
  endgame: ['finisher'],
  time: ['balanced'],
};
const DIAGNOSTIC = [
  { off: 0, a: 'balanced' },
  { off: 140, a: 'attacker' },
  { off: -140, a: 'strategist' },
  { off: 80, a: 'finisher' },
  { off: -60, a: 'counter' },
] as const;

export function Sparring() {
  const nav = useNavigate();
  const profile = useProfile();
  const rating = useRating();
  const games = useGames();
  const opps = useOwned<SkillOpportunity>('opportunities');
  const stored = useLiveQuery(() => db.kv.get('activeGame'));
  const [mode, setMode] = useState<Mode>('random');
  const [style, setStyle] = useState<ArchetypeId | 'random'>('random');
  const [custom, setCustom] = useState<number | null>(null);
  const [color, setColor] = useState<Color | 'random'>('random');
  const [control, setControl] = useState('10+0');
  const [blind, setBlind] = useState(false);
  const [coaching, setCoaching] = useState<Coaching>('serious');
  const weakness = useMemo(() => (opps ? rankWeaknesses(assess(opps))[0] : undefined), [opps]);
  if (!profile || !rating || !games) return null;

  const active = stored?.value as
    { config: { profileId: string; opponent: { name: string } } } | null | undefined;
  const resumable = active?.config.profileId === profile.id ? active : null;
  const diagnosed = games.filter((g) => g.source === 'diagnostic').length;
  const round = diagnosed % DIAGNOSTIC.length;
  const locked = mode === 'adaptive' && !weakness;

  const start = async () => {
    const seed = randomSeed();
    const tc = CONTROLS.find((c) => c.value === control)!;
    const recent = games
      .filter((g) => g.opponent)
      .slice(0, 6)
      .map((g) => g.opponent!);
    let source: GameSource = blind ? 'sparring-blind' : 'sparring';
    let archetype = style;
    let targetElo = custom ?? undefined;
    let side: Color = color === 'random' ? (seed % 2 ? 'w' : 'b') : color;
    if (mode === 'diagnostic') {
      const d = DIAGNOSTIC[round]!;
      source = 'diagnostic';
      archetype = d.a;
      targetElo = rating.rating + d.off;
      side = round % 2 ? 'b' : 'w';
    } else if (mode === 'adaptive' && weakness) {
      source = 'adaptive';
      const pool = TESTS[weakness.skill];
      archetype = pool[seed % pool.length]!;
    } else if (mode === 'guided') source = 'guided';
    await useSession.getState().start({
      source,
      opponent: generateOpponent({
        rating: rating.rating,
        deviation: rating.deviation,
        seed,
        archetype,
        targetElo,
        recent,
      }),
      color: side,
      timeControl: { baseMs: tc.baseMs, incMs: tc.incMs },
      blind: mode === 'random' && blind,
      coaching: mode === 'guided' ? coaching : undefined,
      playerName: profile.name,
      playerElo: rating.rating,
      profileId: profile.id,
    });
    nav('/sparring/play');
  };

  return (
    <Page
      title="Sparring"
      intro="Every opponent is made up on the spot, with their own strength, habits and blind spots."
    >
      {resumable && (
        <div className="note gold row between" style={{ marginBottom: '1.5rem' }}>
          <p>
            Your game against {resumable.config.opponent.name} is still open. Starting another one discards
            it.
          </p>
          <Link className="btn primary" to="/sparring/play">
            Resume game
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
          <fieldset>
            <legend className="vh">Kind of game</legend>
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
          {mode === 'diagnostic' && (
            <p className="note">
              Game {round + 1} of {DIAGNOSTIC.length}. Strength, style and colour are set for you.
            </p>
          )}
          {mode === 'adaptive' &&
            (weakness ? (
              <p className="note">
                {SKILLS[weakness.skill].name} costs you the most right now, so you will meet a{' '}
                {TESTS[weakness.skill].map((a) => ARCHETYPES[a].name.toLowerCase()).join(' or a ')}. These
                games count less towards your profile, because they are chosen to be awkward.
              </p>
            ) : (
              <p className="note">
                This needs at least three analysed games with enough evidence to name a weakness. Play a few
                random opponents first.
              </p>
            ))}
          {mode === 'guided' && (
            <Choices
              label="When should the coach step in?"
              value={coaching}
              onChange={setCoaching}
              options={[
                { value: 'serious', label: 'Serious mistakes' },
                { value: 'every', label: 'Every slip' },
                { value: 'off', label: 'Only when I ask' },
              ]}
            />
          )}
          <Choices label="Time control" value={control} onChange={setControl} options={CONTROLS} />
          {mode !== 'diagnostic' && (
            <Choices
              label="Your colour"
              value={color}
              onChange={setColor}
              options={[
                { value: 'random', label: 'Random' },
                { value: 'w', label: 'White' },
                { value: 'b', label: 'Black' },
              ]}
            />
          )}
          {(mode === 'random' || mode === 'guided') && (
            <>
              <div className="stack" style={{ '--gap': '0.5rem' } as React.CSSProperties}>
                <Choices
                  label="Opponent strength"
                  value={custom === null ? 'near' : 'set'}
                  onChange={(v) => setCustom(v === 'near' ? null : rating.rating)}
                  options={[
                    { value: 'near', label: 'Near my level' },
                    { value: 'set', label: 'Choose' },
                  ]}
                />
                {custom !== null && (
                  <label className="field">
                    <span className="num">About {custom}</span>
                    <input
                      type="range"
                      min={MIN_ELO}
                      max={MAX_ELO}
                      step={25}
                      value={custom}
                      onChange={(e) => setCustom(Number(e.target.value))}
                      aria-label="Target strength"
                    />
                  </label>
                )}
              </div>
              <label className="field" style={{ maxWidth: '20rem' }}>
                <span>Opponent style</span>
                <select
                  className="input"
                  value={style}
                  onChange={(e) => setStyle(e.target.value as typeof style)}
                >
                  <option value="random">Surprise me</option>
                  {ARCHETYPE_IDS.map((a) => (
                    <option key={a} value={a}>
                      {ARCHETYPES[a].name}
                    </option>
                  ))}
                </select>
                {style !== 'random' && <span className="small dim">{ARCHETYPES[style].blurb}</span>}
              </label>
            </>
          )}
          {mode === 'random' && (
            <label className="check">
              <input type="checkbox" checked={blind} onChange={(e) => setBlind(e.target.checked)} />
              Hide the opponent’s strength and style until the game ends
            </label>
          )}
          <button className="btn primary big" style={{ alignSelf: 'flex-start' }} disabled={locked}>
            Start game
          </button>
        </form>
        <aside className="stack">
          <h2>Your sparring strength</h2>
          <p className="num" style={{ font: '600 2.5rem/1 var(--display)' }}>
            {rating.rating}
          </p>
          <p className="dim">
            Give or take {rating.deviation}, from {rating.basis}.{' '}
            {rating.games < 5 ? 'It moves quickly at first and settles as you play.' : ''}
          </p>
          <RatingChart points={rating.history} />
          <p className="small dim">
            This is an estimate inside this app. Opponent strengths are calibrated by simulation, not against
            rated people, and this number never changes your Chess.com rating.
          </p>
        </aside>
      </div>
    </Page>
  );
}
