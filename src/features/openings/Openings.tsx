import { Chess } from 'chess.js';
import { BookmarkPlus, ChevronFirst, ChevronLeft, FlipVertical2, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '@/app/store';
import { Board } from '@/components/Board';
import { ago, Choices, Empty, Page } from '@/components/ui';
import { numberLine, opponentOf, playUci, START_FEN } from '@/core/chess/game';
import { loadOpenings, type OpeningBook } from '@/core/chess/openings';
import { checkup, firstDeparture, resultsAt, scoreOf, type Tally } from '@/core/openings/personal';
import { INTERVALS } from '@/core/training/srs';
import { useGames, useOwned, useProfile } from '@/hooks/data';
import { db } from '@/services/storage/db';
import type { Color, PlayerProfile, RepertoireLine, SkillOpportunity } from '@/types';
import { newId } from '@/utils/rng';
import { cue } from '@/utils/sound';

type Tab = 'explore' | 'repertoire' | 'doctor';
const play = (moves: string[]) => {
  const c = new Chess();
  moves.forEach((m) => c.move(m));
  return c;
};
const tallyText = (t: Tally) =>
  `${t.games} ${t.games === 1 ? 'game' : 'games'}, ${Math.round(scoreOf(t) * 100)}% score`;

export function Openings() {
  const profile = useProfile();
  const [book, setBook] = useState<OpeningBook | null>(null);
  const [tab, setTab] = useState<Tab>('explore');
  const [moves, setMoves] = useState<string[]>([]);
  const [drill, setDrill] = useState<RepertoireLine[] | null>(null);
  const lines = useOwned<RepertoireLine>('repertoire');
  useEffect(() => void loadOpenings().then(setBook), []);
  if (!profile || !lines) return null;
  if (!book)
    return (
      <Page title="Openings">
        <p className="dim">Loading the opening book…</p>
      </Page>
    );
  if (drill) return <Drill lines={drill} onExit={() => setDrill(null)} />;
  const show = (m: string[]) => {
    setMoves(m);
    setTab('explore');
  };
  return (
    <Page title="Openings" intro="Know what you play, and what goes wrong when you play it." bare>
      <div className="tabs" role="tablist" style={{ marginBottom: '1.5rem' }}>
        {(
          [
            ['explore', 'Explorer'],
            ['repertoire', `Repertoire (${lines.length})`],
            ['doctor', 'Opening doctor'],
          ] as [Tab, string][]
        ).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      {tab === 'explore' && (
        <Explorer book={book} moves={moves} setMoves={setMoves} profile={profile} lines={lines} />
      )}
      {tab === 'repertoire' && <Repertoire lines={lines} onShow={show} onDrill={setDrill} />}
      {tab === 'doctor' && <Doctor lines={lines} />}
    </Page>
  );
}

function Explorer({
  book,
  moves,
  setMoves,
  profile,
  lines,
}: {
  book: OpeningBook;
  moves: string[];
  setMoves: (m: string[]) => void;
  profile: PlayerProfile;
  lines: RepertoireLine[];
}) {
  const games = useGames();
  const notify = useApp((s) => s.notify);
  const [flip, setFlip] = useState(false);
  const [q, setQ] = useState('');
  const chess = useMemo(() => play(moves), [moves]);
  const fen = chess.fen();
  const last = chess.history({ verbose: true }).at(-1);
  const node = book.node(moves);
  const named = useMemo(() => {
    for (let n = moves.length; n > 0; n--) {
      const hit = book.at(play(moves.slice(0, n)).fen());
      if (hit) return { hit, exact: n === moves.length };
    }
    return null;
  }, [book, moves]);
  const mine = useMemo(() => resultsAt(games ?? [], fen), [games, fen]);
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length
      ? book.lines
          .filter((l) => words.every((w) => `${l.eco} ${l.name}`.toLowerCase().includes(w)))
          .sort((a, b) => a.moves.length - b.moves.length)
          .slice(0, 8)
      : [];
  }, [book, q]);
  const children = [...(node?.children ?? new Map<string, { count: number }>())].sort(
    (a, b) => b[1].count - a[1].count,
  );
  const others = [...mine.next].filter(([san]) => !node?.children.has(san));
  const add = async (color: Color) => {
    if (lines.some((l) => l.color === color && l.moves.join(' ') === moves.join(' ')))
      return notify('That line is already in your repertoire.');
    await db.repertoire.add({
      id: newId(),
      profileId: profile.id,
      color,
      name: named?.hit.name ?? 'Unnamed line',
      eco: named?.hit.eco ?? '',
      moves,
      createdAt: Date.now(),
      box: 0,
      dueAt: 0,
    });
    notify(`Added to your ${color === 'w' ? 'White' : 'Black'} repertoire.`);
  };
  const name = (san: string) => {
    const c = new Chess(fen);
    c.move(san);
    return book.at(c.fen())?.name;
  };
  return (
    <div className="play">
      <div className="board-col">
        <Board
          fen={fen}
          orientation={flip ? 'b' : 'w'}
          movable="both"
          onMove={(_, san) => setMoves([...moves, san])}
          lastMove={last ? last.from + last.to : null}
        />
        <div className="row between" style={{ marginTop: '0.75rem' }}>
          <div className="row" style={{ '--gap': '0.25rem' } as React.CSSProperties}>
            <button className="btn icon" onClick={() => setMoves([])} aria-label="Back to the start">
              <ChevronFirst size={18} />
            </button>
            <button
              className="btn icon"
              onClick={() => setMoves(moves.slice(0, -1))}
              aria-label="Take back a move"
            >
              <ChevronLeft size={18} />
            </button>
          </div>
          <button className="btn icon ghost" onClick={() => setFlip(!flip)} aria-label="Flip board">
            <FlipVertical2 size={18} />
          </button>
        </div>
      </div>
      <div className="side stack" style={{ '--gap': '1.25rem' } as React.CSSProperties}>
        <div>
          <label className="field">
            <span>
              <Search size={14} aria-hidden style={{ verticalAlign: '-2px' }} /> Find an opening by name or
              ECO code
            </span>
            <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          {found.length > 0 && (
            <ul className="list">
              {found.map((l) => (
                <li key={l.epd}>
                  <button
                    className="btn ghost"
                    style={{ justifyContent: 'flex-start', textAlign: 'left', width: '100%' }}
                    onClick={() => {
                      setMoves(l.moves);
                      setQ('');
                    }}
                  >
                    <span className="dim num">{l.eco}</span> {l.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div aria-live="polite">
          <h2>{named ? named.hit.name : moves.length ? 'Unnamed position' : 'Starting position'}</h2>
          <p className="dim num">
            {named && (
              <>
                {named.hit.eco}
                {named.exact ? '. ' : ', left the book since. '}
              </>
            )}
            {moves.length ? numberLine(START_FEN, moves) : 'Play a move on the board or pick one below.'}
          </p>
        </div>
        {moves.length > 1 && (
          <div className="row">
            <button className="btn" onClick={() => void add('w')}>
              <BookmarkPlus size={16} /> Learn as White
            </button>
            <button className="btn" onClick={() => void add('b')}>
              <BookmarkPlus size={16} /> Learn as Black
            </button>
          </div>
        )}
        {mine.total.games > 0 && <p>You have been here in {tallyText(mine.total)}.</p>}
        {children.length + others.length > 0 ? (
          <table className="table">
            <thead>
              <tr>
                <th>Move</th>
                <th>Leads to</th>
                <th>Your games</th>
              </tr>
            </thead>
            <tbody>
              {children.slice(0, 14).map(([san, c]) => {
                const t = mine.next.get(san);
                return (
                  <tr key={san}>
                    <td>
                      <button
                        className="btn"
                        style={{ minHeight: '2.1rem', padding: '0 0.7rem' }}
                        onClick={() => setMoves([...moves, san])}
                      >
                        {san}
                      </button>
                    </td>
                    <td>
                      <span>{name(san) ?? ''}</span>{' '}
                      <span className="small dim num">
                        {c.count} named {c.count === 1 ? 'line' : 'lines'}
                      </span>
                    </td>
                    <td className="num small">{t ? tallyText(t) : ''}</td>
                  </tr>
                );
              })}
              {others.map(([san, t]) => (
                <tr key={san}>
                  <td>
                    <button
                      className="btn"
                      style={{ minHeight: '2.1rem', padding: '0 0.7rem' }}
                      onClick={() => setMoves([...moves, san])}
                    >
                      {san}
                    </button>
                  </td>
                  <td className="dim">Outside the book</td>
                  <td className="num small">{tallyText(t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="dim">
            No named lines go further.{' '}
            <Link to={`/analysis?fen=${encodeURIComponent(fen)}`}>Look at it with the engine</Link>
          </p>
        )}
        <p className="small dim">
          Moves are ordered by how many named openings follow, which is not the same as how good they are.
        </p>
      </div>
    </div>
  );
}

function Repertoire({
  lines,
  onShow,
  onDrill,
}: {
  lines: RepertoireLine[];
  onShow: (m: string[]) => void;
  onDrill: (l: RepertoireLine[]) => void;
}) {
  const games = useGames() ?? [];
  const now = Date.now();
  const due = lines.filter((l) => l.dueAt <= now);
  const left = games.slice(0, 40).flatMap((g) => {
    const d = firstDeparture(g, lines);
    return d && d.by !== 'end' && d.ply >= 2 ? [{ g, d }] : [];
  });
  if (!lines.length)
    return (
      <Empty title="Your repertoire is empty">
        Walk through an opening in the explorer, or search for one, then choose “Learn as White” or “Learn as
        Black”. You will be asked to replay it at growing intervals.
      </Empty>
    );
  return (
    <div className="cols">
      <div className="stack" style={{ '--gap': '1.5rem' } as React.CSSProperties}>
        <button
          className="btn primary big"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => onDrill(due.length ? due : lines)}
        >
          {due.length
            ? `Practise ${due.length} due ${due.length === 1 ? 'line' : 'lines'}`
            : 'Practise all lines anyway'}
        </button>
        {(['w', 'b'] as Color[]).map((c) => {
          const mine = lines.filter((l) => l.color === c);
          return mine.length ? (
            <section key={c}>
              <h2>As {c === 'w' ? 'White' : 'Black'}</h2>
              <ul className="list">
                {mine.map((l) => (
                  <li key={l.id} style={{ padding: '0.75rem 0' }}>
                    <div className="row between">
                      <strong>{l.name}</strong>
                      <span className="small dim">
                        {l.dueAt <= now
                          ? 'Due now'
                          : `Due in ${Math.ceil((l.dueAt - now) / 86_400_000)} days`}
                      </span>
                    </div>
                    <p className="dim num">{numberLine(START_FEN, l.moves)}</p>
                    <div
                      className="row"
                      style={{ '--gap': '0.25rem', marginLeft: '-0.75rem' } as React.CSSProperties}
                    >
                      <button className="btn ghost" onClick={() => onDrill([l])}>
                        Practise
                      </button>
                      <button className="btn ghost" onClick={() => onShow(l.moves)}>
                        Open
                      </button>
                      <button className="btn ghost" onClick={() => void db.repertoire.delete(l.id)}>
                        Remove
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null;
        })}
      </div>
      <aside className="stack">
        <h2>Where your games left it</h2>
        {left.length ? (
          <ul className="list">
            {left.slice(0, 8).map(({ g, d }) => (
              <li key={g.id} style={{ padding: '0.6rem 0' }}>
                <Link to={`/games/${g.id}?ply=${d.ply + 1}`}>{opponentOf(g)}</Link>,{' '}
                {ago(g.playedAt).toLowerCase()}
                <p className="small dim">
                  {d.by === 'you' ? 'You' : 'Your opponent'} played {d.played} on move{' '}
                  {Math.floor(d.ply / 2) + 1}. Your line has {d.expected}.
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dim">None of your recent games followed one of these lines yet.</p>
        )}
      </aside>
    </div>
  );
}

function Drill({ lines, onExit }: { lines: RepertoireLine[]; onExit: () => void }) {
  const [i, setI] = useState(0);
  const [ply, setPly] = useState(0);
  const [slips, setSlips] = useState(0);
  const [note, setNote] = useState('');
  const [reveal, setReveal] = useState(false);
  const line = lines[i];
  const fen = useMemo(() => (line ? play(line.moves.slice(0, ply)).fen() : START_FEN), [line, ply]);
  const mine = !!line && (ply % 2 === 0 ? 'w' : 'b') === line.color;
  const finished = !!line && ply >= line.moves.length;
  useEffect(() => {
    if (!line || finished || mine) return;
    const t = setTimeout(() => {
      setPly(ply + 1);
      cue('move');
    }, 500);
    return () => clearTimeout(t);
  }, [line, ply, mine, finished]);
  useEffect(() => {
    if (!finished || !line) return;
    const early = line.dueAt > Date.now();
    const box = slips
      ? Math.max(0, line.box - 2)
      : early
        ? line.box
        : Math.min(INTERVALS.length - 1, line.box + 1);
    const next = Date.now() + (slips ? 0.5 : Math.max(1, INTERVALS[box]!)) * 86_400_000;
    void db.repertoire.update(line.id, { box, dueAt: early && !slips ? line.dueAt : next });
    // Runs once per finished line.
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!line)
    return (
      <Page title="Repertoire practice">
        <div className="stack" style={{ alignItems: 'flex-start' }}>
          <p>All lines done.</p>
          <button className="btn primary" onClick={onExit}>
            Back to openings
          </button>
        </div>
      </Page>
    );
  const expected = line.moves[ply];
  const c = new Chess(fen);
  const target = expected && mine ? c.moves({ verbose: true }).find((m) => m.san === expected) : undefined;
  const prev = play(line.moves.slice(0, ply)).history({ verbose: true }).at(-1);
  return (
    <Page
      title="Repertoire practice"
      intro={`Line ${i + 1} of ${lines.length}`}
      actions={
        <button className="btn ghost" onClick={onExit}>
          Stop
        </button>
      }
      bare
    >
      <div className="play">
        <div className="board-col">
          <Board
            fen={fen}
            orientation={line.color}
            movable={mine && !finished ? line.color : null}
            lastMove={prev ? prev.from + prev.to : null}
            arrows={reveal && target ? [{ from: target.from, to: target.to, tone: 'good' }] : []}
            onMove={(uci, san) => {
              if (san === expected || playUci(new Chess(fen), uci)?.san === expected) {
                setNote('');
                setReveal(false);
                setPly(ply + 1);
                cue('move');
              } else {
                setSlips(slips + 1);
                setReveal(slips > 0);
                setNote(
                  `${san} is not in this line.${slips > 0 ? ` You prepared ${expected}.` : ' Try once more.'}`,
                );
                cue('bad');
              }
            }}
          />
        </div>
        <div className="side">
          <div className="panel stack" aria-live="polite">
            <h2>{line.name}</h2>
            <p className="num dim">
              {ply ? numberLine(START_FEN, line.moves.slice(0, ply)) : 'From the starting position.'}
            </p>
            {note && <p>{note}</p>}
            {finished ? (
              <>
                <p>
                  {slips
                    ? 'Got there. This line will come back tomorrow at the latest.'
                    : 'Clean. You will see it again later.'}
                </p>
                <button
                  className="btn primary"
                  autoFocus
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => {
                    setI(i + 1);
                    setPly(0);
                    setSlips(0);
                    setNote('');
                    setReveal(false);
                  }}
                >
                  {i + 1 < lines.length ? 'Next line' : 'Finish'}
                </button>
              </>
            ) : (
              <>
                <p>{mine ? 'Your move.' : 'Your opponent replies.'}</p>
                {mine && !reveal && (
                  <button
                    className="btn"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={() => {
                      setReveal(true);
                      setSlips(slips + 1);
                      setNote(`You prepared ${expected}.`);
                    }}
                  >
                    Show me
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
}

function Doctor({ lines }: { lines: RepertoireLine[] }) {
  const games = useGames();
  const opps = useOwned<SkillOpportunity>('opportunities');
  const [color, setColor] = useState<Color>('w');
  const rows = useMemo(() => (games && opps ? checkup(games, opps) : []), [games, opps]);
  if (!rows.length)
    return (
      <Empty
        title="No patients yet"
        actions={
          <Link className="btn primary" to="/games?import=1">
            Import games
          </Link>
        }
      >
        Once you have games with a recognised opening, this shows how each one works out for you and the exact
        move that keeps hurting.
      </Empty>
    );
  const mine = rows.filter((r) => r.color === color);
  const worst = mine.filter((r) => r.problem).sort((a, b) => b.problem!.cost - a.problem!.cost)[0];
  return (
    <div className="stack" style={{ '--gap': '1.5rem' } as React.CSSProperties}>
      <Choices
        label="Side"
        hideLabel
        value={color}
        onChange={setColor}
        options={[
          { value: 'w', label: 'White' },
          { value: 'b', label: 'Black' },
        ]}
      />
      {worst?.problem && (
        <div className="row" style={{ alignItems: 'flex-start', '--gap': '1.5rem' } as React.CSSProperties}>
          <div style={{ width: 'min(100%, 17rem)' }}>
            <Board
              fen={worst.problem.fen}
              orientation={color}
              arrows={[
                { from: worst.problem.uci.slice(0, 2), to: worst.problem.uci.slice(2, 4), tone: 'bad' },
              ]}
            />
          </div>
          <div className="stack" style={{ flex: '1 1 18rem', alignItems: 'flex-start' }}>
            <h2>{worst.problem.times > 1 ? 'The habit to fix first' : 'The slip to look at first'}</h2>
            <p>
              In the {worst.family}, {worst.problem.san} cost you{' '}
              {worst.problem.times > 1
                ? `${worst.problem.times} times, ${worst.problem.cost.toFixed(2)} points in total`
                : `about ${worst.problem.cost.toFixed(2)} points in one game`}
              .
            </p>
            <div className="row">
              <Link className="btn primary" to={`/games/${worst.problem.gameId}?ply=${worst.problem.ply}`}>
                See what works instead
              </Link>
              <Link className="btn" to="/training?focus=opening">
                Train openings
              </Link>
            </div>
            {!lines.some((l) => l.color === color) && (
              <p className="small dim">
                You have no {color === 'w' ? 'White' : 'Black'} repertoire yet. One line you trust beats five
                you half remember.
              </p>
            )}
          </div>
        </div>
      )}
      {mine.length ? (
        <table className="table">
          <thead>
            <tr>
              <th>Opening</th>
              <th>Games</th>
              <th>Your score</th>
              <th>Costliest slip</th>
            </tr>
          </thead>
          <tbody>
            {mine.map((r) => (
              <tr key={r.family}>
                <td>{r.family}</td>
                <td className="num">{r.tally.games}</td>
                <td className="num">
                  {Math.round(scoreOf(r.tally) * 100)}%
                  {r.tally.games < 5 && <span className="small dim"> (few games)</span>}
                </td>
                <td>
                  {r.problem ? (
                    <Link to={`/games/${r.problem.gameId}?ply=${r.problem.ply}`}>
                      {r.problem.san} on move {Math.ceil(r.problem.ply / 2)}
                    </Link>
                  ) : (
                    <span className="dim">None found</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="dim">No games with this colour yet.</p>
      )}
    </div>
  );
}
