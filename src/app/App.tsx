import {
  BarChart3,
  BookOpen,
  Crown,
  Ellipsis,
  FlaskConical,
  GraduationCap,
  House,
  Library,
  type LucideIcon,
  PanelLeft,
  Pause,
  Play,
  Puzzle,
  Settings as Cog,
  Swords,
  Target,
  X,
  Bookmark,
} from 'lucide-react';
import { Component, lazy, type ReactNode, Suspense, useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Mascot } from '@/components/Mascot';
import { Modal } from '@/components/ui';
import { Onboarding } from '@/features/onboarding/Onboarding';
import { t } from '@/i18n';
import { useQueue } from '@/services/runtime';
import { useApp } from './store';

const page = <K extends string>(f: () => Promise<Record<K, () => ReactNode>>, k: K) =>
  lazy(() => f().then((m) => ({ default: m[k] })));
const Home = page(() => import('@/features/home/Home'), 'Home');
const Games = page(() => import('@/features/games/Games'), 'Games');
const GameLab = page(() => import('@/features/games/GameLab'), 'GameLab');
const Sparring = page(() => import('@/features/sparring/Sparring'), 'Sparring');
const PlayRoom = page(() => import('@/features/sparring/PlayRoom'), 'PlayRoom');
const Training = page(() => import('@/features/training/Training'), 'Training');
const Session = page(() => import('@/features/training/Session'), 'Session');
const Dna = page(() => import('@/features/dna/Dna'), 'Dna');
const Puzzles = page(() => import('@/features/puzzles/Puzzles'), 'Puzzles');
const Openings = page(() => import('@/features/openings/Openings'), 'Openings');
const Endgames = page(() => import('@/features/endgames/Endgames'), 'Endgames');
const Academy = page(() => import('@/features/academy/Academy'), 'Academy');
const Collection = page(() => import('@/features/collection/Collection'), 'Collection');
const Analysis = page(() => import('@/features/analysis/Analysis'), 'Analysis');
const Settings = page(() => import('@/features/settings/Settings'), 'Settings');

type Item = [to: string, label: string, icon: LucideIcon];
const GROUPS: { heading: string | null; items: Item[] }[] = [
  { heading: null, items: [['/', t.nav.home, House]] },
  {
    heading: t.groups.play,
    items: [
      ['/sparring', t.nav.sparring, Swords],
      ['/games', t.nav.games, Library],
      ['/analysis', t.nav.analysis, FlaskConical],
    ],
  },
  {
    heading: t.groups.improve,
    items: [
      ['/training', t.nav.training, Target],
      ['/puzzles', t.nav.puzzles, Puzzle],
      ['/dna', t.nav.dna, BarChart3],
      ['/collection', t.nav.collection, Bookmark],
    ],
  },
  {
    heading: t.groups.study,
    items: [
      ['/openings', t.nav.openings, BookOpen],
      ['/endgames', t.nav.endgames, Crown],
      ['/academy', t.nav.academy, GraduationCap],
    ],
  },
];
const PRIMARY: Item[] = [
  ['/', t.nav.home, House],
  ['/sparring', t.nav.sparring, Swords],
  ['/training', t.nav.training, Target],
  ['/games', t.nav.games, Library],
];

function JobStatus() {
  const q = useQueue();
  if (!q.current && !q.items.length) return null;
  const pct = q.total ? Math.round((100 * q.done) / q.total) : 0;
  return (
    <div className="job" role="status">
      <span className="grow label">
        {q.error ? 'Analysis stopped' : q.paused ? 'Analysis paused' : `Analysing ${pct}%`}
        {q.items.length > 0 && <span className="dim"> ({q.items.length} waiting)</span>}
      </span>
      <button
        className="btn ghost icon"
        style={{ minHeight: '1.75rem', width: '1.75rem' }}
        onClick={q.paused ? q.resume : q.pause}
        aria-label={q.paused ? 'Resume analysis' : 'Pause analysis'}
      >
        {q.paused ? <Play size={14} /> : <Pause size={14} />}
      </button>
      <button
        className="btn ghost icon label"
        style={{ minHeight: '1.75rem', width: '1.75rem' }}
        onClick={() => q.cancel()}
        aria-label="Cancel all analysis"
      >
        <X size={14} />
      </button>
    </div>
  );
}

class Boundary extends Component<
  { children: ReactNode; route: string },
  { error: Error | null; route: string }
> {
  state = { error: null as Error | null, route: this.props.route };
  static getDerivedStateFromError = (error: Error) => ({ error });
  static getDerivedStateFromProps(p: { route: string }, s: { route: string }) {
    return p.route === s.route ? null : { route: p.route, error: null };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page stack" role="alert" style={{ alignItems: 'flex-start' }}>
        <h1>This page ran into a problem</h1>
        <p className="dim">
          Your games and progress are stored safely on this device. Reloading usually fixes it.
        </p>
        <p className="small dim">{this.state.error.message}</p>
        <button className="btn primary" onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}

export function App() {
  const { ready, failed, profileId, settings, set, toast, init } = useApp();
  const [more, setMore] = useState(false);
  const loc = useLocation();
  useEffect(() => {
    void init().then(() => useQueue.getState().restore());
  }, [init]);
  useEffect(() => {
    setMore(false);
    window.scrollTo(0, 0);
  }, [loc.pathname]);

  if (failed)
    return (
      <main>
        <div className="page stack" role="alert">
          <h1>Storage is not available</h1>
          <p>
            Fork Ur Queen keeps everything on this device and needs browser storage to do it. Leave private
            browsing, or allow site data, then reload.
          </p>
          <p className="small dim">{failed}</p>
        </div>
      </main>
    );
  if (!ready) return null;
  if (!profileId) return <Onboarding />;

  const link = ([to, label, Icon]: Item) => (
    <li key={to}>
      <NavLink
        className="nav"
        to={to}
        end={to === '/'}
        title={settings.railCollapsed ? label : undefined}
        aria-label={label}
      >
        <Icon size={18} aria-hidden />
        <span className="label">{label}</span>
      </NavLink>
    </li>
  );
  return (
    <div className={`app ${settings.railCollapsed ? 'collapsed' : ''}`}>
      <nav className="rail" aria-label="Main">
        <Link className="brand" to="/">
          <Mascot size={34} />
          <span className="label">Fork Ur Queen</span>
        </Link>
        {GROUPS.map((g, i) => (
          <div key={i}>
            {g.heading && <div className="heading">{g.heading}</div>}
            <ul>{g.items.map(link)}</ul>
          </div>
        ))}
        <div className="foot stack" style={{ '--gap': '0.5rem' } as React.CSSProperties}>
          <JobStatus />
          <ul>
            {link(['/settings', t.nav.settings, Cog])}
            <li>
              <button
                className="btn ghost"
                style={{
                  width: '100%',
                  justifyContent: settings.railCollapsed ? 'center' : 'flex-start',
                  paddingInline: '0.7rem',
                  color: 'var(--dim)',
                }}
                onClick={() => set({ railCollapsed: !settings.railCollapsed })}
                aria-label={settings.railCollapsed ? 'Expand navigation' : 'Collapse navigation'}
              >
                <PanelLeft size={18} />
                <span className="label">Collapse</span>
              </button>
            </li>
          </ul>
        </div>
      </nav>
      <main id="main">
        <Boundary route={loc.pathname}>
          <Suspense fallback={<div className="page dim">Loading…</div>}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/games" element={<Games />} />
              <Route path="/games/:id" element={<GameLab />} />
              <Route path="/sparring" element={<Sparring />} />
              <Route path="/sparring/play" element={<PlayRoom />} />
              <Route path="/training" element={<Training />} />
              <Route path="/training/:id" element={<Session />} />
              <Route path="/dna" element={<Dna />} />
              <Route path="/puzzles" element={<Puzzles />} />
              <Route path="/openings" element={<Openings />} />
              <Route path="/endgames" element={<Endgames />} />
              <Route path="/academy" element={<Academy />} />
              <Route path="/collection" element={<Collection />} />
              <Route path="/analysis" element={<Analysis />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </Boundary>
      </main>
      <nav className="bottom-nav" aria-label="Main, compact">
        {PRIMARY.map(([to, label, Icon]) => (
          <NavLink key={to} to={to} end={to === '/'}>
            <Icon size={20} aria-hidden />
            {label}
          </NavLink>
        ))}
        <button onClick={() => setMore(true)} aria-haspopup="dialog">
          <Ellipsis size={20} aria-hidden />
          {t.nav.more}
        </button>
      </nav>
      <Modal open={more} onClose={() => setMore(false)} title={t.nav.more}>
        <JobStatus />
        <ul className="choices">
          {[
            ...GROUPS.flatMap((g) => g.items).filter((i) => !PRIMARY.some((p) => p[0] === i[0])),
            ['/settings', t.nav.settings, Cog] as Item,
          ].map(([to, label, Icon]) => (
            <li key={to}>
              <Link className="btn" to={to} onClick={() => setMore(false)}>
                <Icon size={18} aria-hidden /> {label}
              </Link>
            </li>
          ))}
        </ul>
        <button className="btn ghost" onClick={() => setMore(false)}>
          Close
        </button>
      </Modal>
      {toast && (
        <div className="toast" role="status" key={toast.id}>
          {toast.text}
        </div>
      )}
    </div>
  );
}
