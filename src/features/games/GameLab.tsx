import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bookmark,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Download,
  FlipVertical2,
  Pause,
  Play,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useApp } from '@/app/store';
import { type Arrow, Board } from '@/components/Board';
import { EngineLines } from '@/components/EngineLines';
import { Captured } from '@/components/Captured';
import { MoveCard } from '@/components/MoveCard';
import { PositionNotes } from '@/components/PositionNotes';
import { Solver } from '@/components/Solver';
import { ago, Choices, download, EvalBar, Modal, MoveList, Page, Timeline } from '@/components/ui';
import { CLASS_INFO, explainMove, summariseGame } from '@/core/coaching/coach';
import { capturedPieces, material, parseBoard, turnOf } from '@/core/chess/board';
import { fenAt, moveLabel, opponentOf, playUci, resultFor } from '@/core/chess/game';
import { ANALYSIS_VERSION, isError, isSerious } from '@/core/classification/classify';
import { enginePositionAt } from '@/core/engine/position';
import { ARCHETYPES } from '@/core/opponents/archetypes';
import { assess } from '@/core/player-model/assess';
import { SKILLS } from '@/core/player-model/evidence';
import { useOwned, useProfile } from '@/hooks/data';
import { useLiveEval } from '@/hooks/liveEval';
import { useVerdict } from '@/hooks/verdict';
import { useSpeech } from '@/hooks/speech';
import { useQueue } from '@/services/runtime';
import { db } from '@/services/storage/db';
import { deleteGame, saveAnalysis } from '@/services/storage/repo';
import type {
  AnalysisPreset,
  Color,
  Exercise,
  Game,
  GameAnalysis,
  GameMove,
  MoveAnalysis,
  MoveClass,
  PlayerProfile,
  SkillOpportunity,
} from '@/types';
import { newId } from '@/utils/rng';
import { SOURCE_NAME } from './Games';

type Tab = 'summary' | 'moves' | 'deep';
/** A line beside the game: a prepared one, or whatever the player tries. */
interface Branch {
  /** Ply of the game it starts from. */
  from: number;
  moves: GameMove[];
  at: number;
  title: string;
  /** Ply to return to. */
  back: number;
}
const WHAT_IF = 'What if';

export function GameLab() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const profile = useProfile();
  const game = useLiveQuery(() => db.games.get(id).then((g) => g ?? null), [id]);
  const analysis = useLiveQuery(() => db.analyses.get(id).then((a) => a ?? null), [id]);
  const exercises = useLiveQuery(() => db.exercises.where('gameId').equals(id).toArray(), [id]);
  if (game === undefined || analysis === undefined || !profile || !exercises) return null;
  if (!game || game.profileId !== profile.id)
    return (
      <Page title="Game not found">
        <p>
          It may have been deleted, or it belongs to another profile.{' '}
          <Link to="/games">Back to your games</Link>
        </p>
      </Page>
    );
  const retry = Number(params.get('retry'));
  const initial = retry || Number(params.get('ply')) || 0;
  const ex = retry ? exercises.find((e) => e.ply === retry) : undefined;
  if (ex)
    return (
      <Page title="Second chance" intro={`Move ${Math.ceil(retry / 2)} against ${opponentOf(game)}`} bare>
        <Solver
          key={ex.id}
          exercise={ex}
          profileId={profile.id}
          nextLabel="Back to the review"
          onNext={() => setParams({ ply: String(retry) }, { replace: true })}
          header={
            <button
              className="btn ghost"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => setParams({ ply: String(retry) }, { replace: true })}
            >
              <ChevronLeft size={16} /> Leave without solving
            </button>
          }
        />
      </Page>
    );
  return (
    <Lab
      key={`${id}:${initial}`}
      game={game}
      analysis={analysis}
      exercises={exercises}
      profile={profile}
      initialPly={initial}
    />
  );
}

function Lab({
  game,
  analysis,
  exercises,
  profile,
  initialPly,
}: {
  game: Game;
  analysis: GameAnalysis | null;
  exercises: Exercise[];
  profile: PlayerProfile;
  initialPly: number;
}) {
  const nav = useNavigate();
  const [, setParams] = useSearchParams();
  const notify = useApp((s) => s.notify);
  const queue = useQueue();
  const speech = useSpeech();
  const [tab, setTab] = useState<Tab>(initialPly ? 'moves' : 'summary');
  const [ply, setPly] = useState(Math.min(initialPly, game.moves.length));
  const [flip, setFlip] = useState(game.playerColor === 'b');
  const [branch, setBranch] = useState<Branch | null>(null);
  const [guess, setGuess] = useState(false);
  const [lines, setLines] = useState(3);
  const [unlimited, setUnlimited] = useState(false);
  const [removing, setRemoving] = useState(false);
  const allOpps = useOwned<SkillOpportunity>('opportunities');

  const running = queue.current?.gameId === game.id;
  const waiting = queue.items.some((i) => i.gameId === game.id);
  const n = game.moves.length;
  const go = useCallback(
    (p: number) => {
      setBranch(null);
      setPly(Math.max(0, Math.min(n, p)));
      // Reaching a move is a question about that move, so answer it.
      if (p > 0) setTab((t) => (t === 'summary' ? 'moves' : t));
    },
    [n],
  );

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (
        /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ||
        el.closest('[role=grid],dialog') ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      const step = (d: number) => {
        e.preventDefault();
        if (branch) setBranch({ ...branch, at: Math.max(0, Math.min(branch.moves.length, branch.at + d)) });
        else go(ply + d);
      };
      if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'Home') {
        e.preventDefault();
        go(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        go(n);
      } else if (e.key === 'f') setFlip((f) => !f);
      else if (e.key === 'Escape') setBranch(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [ply, go, n, branch]);

  const line: Pick<Game, 'initialFen' | 'moves'> = branch
    ? {
        initialFen: game.initialFen,
        moves: [...game.moves.slice(0, branch.from), ...branch.moves.slice(0, branch.at)],
      }
    : { initialFen: game.initialFen, moves: game.moves.slice(0, ply) };
  const fen = fenAt(line, line.moves.length);
  const boards = [line.initialFen, ...line.moves.map((m) => m.fenAfter)].map(parseBoard);
  const taken = capturedPieces(boards);
  const points = material(boards.at(-1)!);
  const live = useLiveEval(enginePositionAt(line, line.moves.length), {
    enabled: (tab === 'deep' || !!branch) && !running,
    multipv: lines,
    nodes: 600_000,
    infinite: unlimited,
  });

  const verdict = useVerdict(line, !!branch && branch.at > 0);

  const current: MoveAnalysis | undefined = !branch && ply > 0 ? analysis?.moves[ply - 1] : undefined;
  const nextMove = !branch ? analysis?.moves[ply] : undefined;
  const scores = running ? queue.scores : (analysis?.scores ?? []);
  const score = live.evaluation?.lines[0]?.score ?? (branch ? null : (scores[ply] ?? null));
  const orientation: Color = flip ? 'b' : 'w';
  /** Hide the answer when the player asked to guess first and this mistake is theirs. */
  const hidden = guess && current && isSerious(current.classification) && current.color === game.playerColor;
  const canRetry = (p: number) => exercises.some((e) => e.ply === p);

  const arrows: Arrow[] = [];
  if (current && !hidden && current.bestUci && current.bestUci !== current.uci && current.loss >= 0.05) {
    // The board shows the position after the move, so draw the punishment here; the better move is in the text.
    const r = current.replyUci[0];
    if (r && current.cause && !current.cause.kind.startsWith('missed'))
      arrows.push({ from: r.slice(0, 2), to: r.slice(2, 4), tone: 'bad' });
  }
  if (tab === 'deep' || branch)
    live.evaluation?.lines
      .slice(0, 1)
      .forEach(
        (l) =>
          l.moves[0] &&
          arrows.push({ from: l.moves[0].slice(0, 2), to: l.moves[0].slice(2, 4), tone: 'good' }),
      );

  const addMove = (uci: string) => {
    const c = new Chess(fen);
    const m = playUci(c, uci);
    if (!m) return;
    if (!branch && game.moves[ply]?.uci === uci) return go(ply + 1);
    if (branch?.moves[branch.at]?.uci === uci) return setBranch({ ...branch, at: branch.at + 1 });
    const base = branch ?? { from: ply, moves: [], at: 0, back: ply };
    const kept = base.moves.slice(0, base.at);
    const move: GameMove = { ply: base.from + kept.length + 1, san: m.san, uci, fenAfter: c.fen() };
    setBranch({
      from: base.from,
      back: base.back,
      title: WHAT_IF,
      moves: [...kept, move],
      at: kept.length + 1,
    });
  };
  /** Puts a line on the board, first move played, so the player can step through it or change it. */
  const openLine = (title: string, from: number, uci: string[]) => {
    const c = new Chess(fenAt(game, from));
    const moves: GameMove[] = [];
    for (const u of uci) {
      const m = playUci(c, u);
      if (!m) break;
      moves.push({ ply: from + moves.length + 1, san: m.san, uci: u, fenAfter: c.fen() });
    }
    setBranch({ from, moves, at: Math.min(1, moves.length), title, back: ply });
  };
  const slips = (analysis?.moves ?? []).filter(
    (m) => isSerious(m.classification) && (!game.playerColor || m.color === game.playerColor),
  );
  const nextSlip = slips.find((m) => m.ply > (branch?.back ?? ply));
  const lastSlip = slips.findLast((m) => m.ply < (branch?.back ?? ply));

  const save = async () => {
    await db.positions.put({
      id: newId(),
      profileId: profile.id,
      fen,
      label: `Against ${opponentOf(game)}, move ${Math.ceil(Math.max(1, line.moves.length) / 2)}`,
      kind: 'saved',
      gameId: game.id,
      ply: branch ? undefined : ply,
      createdAt: Date.now(),
    });
    notify('Position saved to your collection.');
  };
  const chooseSide = async (color: Color) => {
    await db.games.update(game.id, { playerColor: color });
    if (analysis) {
      const { summarise } = await import('@/core/analysis/pipeline');
      const g = { ...game, playerColor: color };
      await saveAnalysis(g, { ...analysis, ...summarise(analysis.moves, color) });
    }
    setFlip(color === 'b');
  };
  const analyse = (preset: AnalysisPreset) => queue.add([{ gameId: game.id, preset }], true);

  const res = resultFor(game);
  const title = game.playerColor
    ? `${res === 'win' ? 'Win' : res === 'loss' ? 'Loss' : res === 'draw' ? 'Draw' : 'Game'} against ${opponentOf(game)}`
    : `${game.white} – ${game.black}`;
  const last = line.moves.at(-1);
  const plate = (c: Color) => {
    const acc = analysis?.accuracy[c];
    const other: Color = c === 'w' ? 'b' : 'w';
    return (
      <div className="plate">
        <strong>{c === 'w' ? game.white : game.black}</strong>
        <span className="dim num">{c === 'w' ? game.whiteElo : game.blackElo}</span>
        <Captured pieces={taken[other]} color={other} lead={points[c] - points[other]} />
        {acc != null && (
          <span className="num dim" style={{ marginLeft: 'auto' }}>
            {Math.round(acc)}% accuracy
          </span>
        )}
      </div>
    );
  };

  return (
    <Page
      title={title}
      intro={[
        game.opening?.name,
        SOURCE_NAME[game.source],
        ago(game.playedAt),
        game.termination && `ended by ${game.termination.replace(/^.* won (by|on) /i, '')}`,
      ]
        .filter(Boolean)
        .join(', ')}
      bare
      actions={
        <>
          <button
            className="btn icon ghost"
            onClick={() =>
              download(
                `${game.white}-${game.black}.pgn`.replace(/[^\w.-]+/g, '_'),
                game.pgn,
                'application/x-chess-pgn',
              )
            }
            aria-label="Download PGN"
            title="Download PGN"
          >
            <Download size={18} />
          </button>
          <button
            className="btn icon ghost"
            onClick={() => setRemoving(true)}
            aria-label="Delete game"
            title="Delete game"
          >
            <Trash2 size={18} />
          </button>
        </>
      }
    >
      <div className="play">
        <div className="board-col">
          {plate(orientation === 'w' ? 'b' : 'w')}
          <div className="board-wrap">
            <EvalBar score={score} orientation={orientation} />
            <Board
              fen={fen}
              orientation={orientation}
              movable="both"
              onMove={addMove}
              lastMove={last?.uci}
              arrows={arrows}
              badge={
                current && !hidden ? { square: current.uci.slice(2, 4), kind: current.classification } : null
              }
            />
          </div>
          {plate(orientation)}
          <div className="row between">
            <div className="row" style={{ '--gap': '0.25rem' } as React.CSSProperties}>
              <button className="btn icon" onClick={() => go(0)} aria-label="First move">
                <ChevronFirst size={18} />
              </button>
              <button
                className="btn icon"
                onClick={() =>
                  branch ? setBranch({ ...branch, at: Math.max(0, branch.at - 1) }) : go(ply - 1)
                }
                aria-label="Previous move"
              >
                <ChevronLeft size={18} />
              </button>
              <button
                className="btn icon"
                onClick={() =>
                  branch
                    ? setBranch({ ...branch, at: Math.min(branch.moves.length, branch.at + 1) })
                    : go(ply + 1)
                }
                aria-label="Next move"
              >
                <ChevronRight size={18} />
              </button>
              <button className="btn icon" onClick={() => go(n)} aria-label="Last move">
                <ChevronLast size={18} />
              </button>
            </div>
            <div className="row" style={{ '--gap': '0.25rem' } as React.CSSProperties}>
              <button
                className="btn icon ghost"
                onClick={() => void save()}
                aria-label="Save position"
                title="Save position"
              >
                <Bookmark size={18} />
              </button>
              <button
                className="btn icon ghost"
                onClick={() => setFlip(!flip)}
                aria-label="Flip board"
                title="Flip board (F)"
              >
                <FlipVertical2 size={18} />
              </button>
            </div>
          </div>
          {slips.length > 0 && !guess && (
            <div className="row" style={{ marginTop: '0.5rem' }}>
              <button className="btn" disabled={!lastSlip} onClick={() => lastSlip && go(lastSlip.ply)}>
                Previous mistake
              </button>
              <button className="btn" disabled={!nextSlip} onClick={() => nextSlip && go(nextSlip.ply)}>
                Next mistake
              </button>
            </div>
          )}
        </div>

        <div className="side stack">
          {(running || waiting) && (
            <div className="stack" role="status" style={{ '--gap': '0.4rem' } as React.CSSProperties}>
              <span>
                {running
                  ? queue.total && queue.done === queue.total
                    ? 'Double-checking the key moments'
                    : `Analysing this game, ${queue.total ? Math.round((100 * queue.done) / queue.total) : 0}%`
                  : 'Waiting for its turn'}
              </span>
              <div className="progress">
                <i style={{ width: `${queue.total && running ? (100 * queue.done) / queue.total : 0}%` }} />
              </div>
            </div>
          )}
          {queue.error && (
            <p className="note error">
              {queue.error}{' '}
              <button className="btn" onClick={queue.resume}>
                Try again
              </button>
            </p>
          )}
          {scores.length > 1 && (
            <Timeline
              scores={scores}
              moves={analysis?.moves}
              ply={branch ? branch.from : ply}
              onSelect={go}
            />
          )}
          {!game.playerColor && (
            <div className="note gold stack" style={{ '--gap': '0.5rem' } as React.CSSProperties}>
              <p>Which side were you? Your statistics only include games where we know.</p>
              <div className="row">
                <button className="btn" onClick={() => void chooseSide('w')}>
                  White, {game.white}
                </button>
                <button className="btn" onClick={() => void chooseSide('b')}>
                  Black, {game.black}
                </button>
              </div>
            </div>
          )}
          {!analysis && !running && !waiting && (
            <div className="stack" style={{ alignItems: 'flex-start' }}>
              <p className="dim">This game has not been analysed yet.</p>
              <div className="row">
                <button className="btn primary" onClick={() => analyse('standard')}>
                  Analyse game
                </button>
                <button className="btn" onClick={() => analyse('quick')}>
                  Quick look
                </button>
                <button className="btn" onClick={() => analyse('deep')}>
                  Deep analysis
                </button>
              </div>
            </div>
          )}

          {branch && (
            <div className="panel stack">
              <div className="row between">
                <h2>{branch.title}</h2>
                <button className="btn" onClick={() => go(branch.back)}>
                  Back to the game
                </button>
              </div>
              {branch.moves.length > 0 ? (
                <div className="row num" style={{ '--gap': '0.25rem' } as React.CSSProperties}>
                  {branch.moves.map((m, i) => (
                    <button
                      key={i}
                      className="btn"
                      aria-current={branch.at === i + 1}
                      style={{
                        minHeight: '2rem',
                        padding: '0 0.6rem',
                        ...(branch.at === i + 1 ? { borderColor: 'var(--violet)' } : {}),
                      }}
                      onClick={() => setBranch({ ...branch, at: i + 1 })}
                    >
                      {(m.ply % 2 === 1 || i === 0) && moveLabel(m.ply, m.ply % 2 ? 'w' : 'b')} {m.san}
                    </button>
                  ))}
                </div>
              ) : (
                <p>
                  Move a {turnOf(fen) === 'w' ? 'white' : 'black'} piece on the board. You will see what the
                  move does and whether it is any good.
                </p>
              )}
              <div className="row">
                <button
                  className="btn"
                  disabled={!live.evaluation?.lines[0]?.moves[0]}
                  onClick={() => {
                    const best = live.evaluation?.lines[0]?.moves[0];
                    if (best) addMove(best);
                  }}
                >
                  Play the engine’s move
                </button>
                {branch.at > 0 && (
                  <button className="btn" onClick={() => setBranch({ ...branch, at: branch.at - 1 })}>
                    Undo
                  </button>
                )}
              </div>
            </div>
          )}
          {branch && branch.at > 0 && (
            <>
              {verdict.pending && (
                <p className="dim" role="status">
                  Checking {last?.san}…
                </p>
              )}
              {verdict.failed && <p className="bad">The engine could not judge this move.</p>}
              {verdict.move && (
                <MoveCard
                  move={verdict.move}
                  hidden={false}
                  game={{ ...line, playerColor: game.playerColor }}
                  profile={profile}
                  practise={false}
                />
              )}
            </>
          )}
          {branch &&
            (live.error ? (
              <p className="bad">{live.error}</p>
            ) : (
              <EngineLines evaluation={live.evaluation} onPlay={addMove} />
            ))}

          <div className="tabs" role="tablist" aria-label="Review">
            {(
              [
                ['summary', 'Summary'],
                ['moves', 'Move by move'],
                ['deep', 'Engine'],
              ] as [Tab, string][]
            ).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </div>

          {tab === 'summary' && analysis && (
            <Summary
              game={game}
              analysis={analysis}
              profile={profile}
              opps={allOpps ?? []}
              speech={speech}
              onOpen={(p) => {
                setTab('moves');
                go(p);
              }}
              canRetry={canRetry}
              onRetry={(p) => setParams({ retry: String(p) })}
            />
          )}
          {tab === 'summary' && !analysis && game.playerColor && (
            <p className="dim">The summary appears when the analysis is finished.</p>
          )}

          {tab !== 'summary' && analysis && !branch && (
            <MoveCard
              key={ply}
              move={current}
              hidden={!!hidden}
              game={game}
              profile={profile}
              upcoming={nextMove}
              onRetry={canRetry(ply) ? () => setParams({ retry: String(ply) }) : undefined}
              onReveal={() => setGuess(false)}
              onSpeak={speech.supported ? speech.speak : undefined}
            >
              {current && (
                <div className="actions">
                  {current.bestUci && current.bestUci !== current.uci && current.loss >= 0.02 && (
                    <button
                      className={`btn ${isError(current.classification) ? 'primary' : ''}`}
                      onClick={() => openLine('The better move', ply - 1, current.altLines[0]?.uci ?? [])}
                    >
                      Better move
                    </button>
                  )}
                  {current.cause &&
                    !current.cause.kind.startsWith('missed') &&
                    current.replyUci.length > 0 && (
                      <button
                        className="btn"
                        onClick={() => openLine('What goes wrong', ply, current.replyUci)}
                      >
                        What goes wrong
                      </button>
                    )}
                  <button className="btn" onClick={() => openLine(WHAT_IF, ply - 1, [])}>
                    Try another move
                  </button>
                </div>
              )}
            </MoveCard>
          )}
          {tab !== 'summary' && analysis && analysis.version < ANALYSIS_VERSION && !running && !waiting && (
            <div className="note row between">
              <span>This review was made with an older, shallower analysis.</span>
              <button className="btn" onClick={() => analyse(analysis.preset)}>
                Update analysis
              </button>
            </div>
          )}

          {tab === 'moves' && (
            <>
              <MoveList
                moves={game.moves}
                analysis={guess ? undefined : analysis?.moves}
                ply={branch ? -1 : ply}
                onSelect={go}
                startsBlack={game.initialFen.split(' ')[1] === 'b'}
              />
              {game.playerColor && analysis && (
                <label className="check">
                  <input type="checkbox" checked={guess} onChange={(e) => setGuess(e.target.checked)} />
                  Let me guess before revealing my mistakes
                </label>
              )}
              <PositionNotes fen={fen} />
              <p className="small dim">
                Move pieces on the board to try your own ideas. Arrow keys step through the game, F flips the
                board.
              </p>
            </>
          )}

          {tab === 'deep' && !branch && (
            <div className="stack">
              {running ? (
                <p className="dim">Engine lines appear once the game analysis is done.</p>
              ) : live.error ? (
                <p className="bad">{live.error}</p>
              ) : (
                <EngineLines evaluation={live.evaluation} onPlay={addMove} plies={12} />
              )}
              <div className="row">
                <Choices
                  label="Lines"
                  value={lines}
                  onChange={setLines}
                  options={[1, 2, 3, 5].map((v) => ({ value: v, label: String(v) }))}
                />
              </div>
              <label className="check">
                <input type="checkbox" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} />
                Keep searching until I move on
              </label>
              {analysis && (
                <div className="row between">
                  <span className="small dim">
                    Game analysed at {analysis.preset} depth with {analysis.engine}.
                  </span>
                  <div className="row">
                    {analysis.preset !== 'deep' && (
                      <button className="btn" disabled={running} onClick={() => analyse('deep')}>
                        Re-analyse deeply
                      </button>
                    )}
                  </div>
                </div>
              )}
              <MoveList
                moves={game.moves}
                analysis={analysis?.moves}
                ply={ply}
                onSelect={go}
                startsBlack={game.initialFen.split(' ')[1] === 'b'}
              />
            </div>
          )}
        </div>
      </div>
      <Modal open={removing} onClose={() => setRemoving(false)} title="Delete this game?">
        <p>Its analysis, statistics and exercises go with it. This cannot be undone.</p>
        <div className="row">
          <button
            className="btn danger"
            onClick={() => {
              queue.cancel(game.id);
              void deleteGame(game.id).then(() => nav('/games'));
            }}
          >
            Delete game
          </button>
          <button className="btn" onClick={() => setRemoving(false)}>
            Keep it
          </button>
        </div>
      </Modal>
    </Page>
  );
}

const ORDER: MoveClass[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'forced',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

function Summary({
  game,
  analysis,
  profile,
  opps,
  speech,
  onOpen,
  canRetry,
  onRetry,
}: {
  game: Game;
  analysis: GameAnalysis;
  profile: PlayerProfile;
  opps: SkillOpportunity[];
  speech: ReturnType<typeof useSpeech>;
  onOpen: (ply: number) => void;
  canRetry: (ply: number) => boolean;
  onRetry: (ply: number) => void;
}) {
  const s = useMemo(() => summariseGame(game, analysis), [game, analysis]);
  const [full, setFull] = useState(false);
  /** This game against everything before it, for the skill that cost most. */
  const compared = useMemo(() => {
    if (!s.next) return null;
    const before = assess(opps.filter((o) => o.gameId !== game.id && o.playedAt < game.playedAt)).find(
      (a) => a.skill === s.next!.skill,
    )!;
    if (before.confidence === 'insufficient') return null;
    const cost = opps
      .filter((o) => o.gameId === game.id && o.skill === s.next!.skill)
      .reduce((t, o) => t + o.cost, 0);
    return { usual: before.costPerGame, now: cost, games: before.games };
  }, [opps, game, s]);
  const keys = analysis.keyPlies.map((p) => ({
    m: analysis.moves[p - 1]!,
    x: explainMove(analysis.moves[p - 1]!, game, profile.explanation),
  }));
  const text = [
    s.headline,
    s.strength,
    s.improve,
    s.clock,
    ...keys.map((k) => `Move ${Math.ceil(k.m.ply / 2)}. ${k.x.what} ${k.x.instead ?? ''}`),
  ]
    .filter(Boolean)
    .join(' ');
  const o = game.opponent;
  return (
    <div className="stack" style={{ '--gap': '1.25rem' } as React.CSSProperties}>
      <div className="stack" style={{ '--gap': '0.6rem' } as React.CSSProperties}>
        <h2>{s.headline}</h2>
        {o && (
          <p className="dim">
            {o.name}, {ARCHETYPES[o.archetype].name.toLowerCase()}, about {o.elo} strength.{' '}
            {ARCHETYPES[o.archetype].blurb}
          </p>
        )}
        {game.playerColor && (
          <>
            <p>{s.strength}</p>
            <p>{s.improve}</p>
          </>
        )}
        {s.clock && <p>{s.clock}</p>}
        {compared && (
          <p className="dim">
            {SKILLS[s.next!.skill].name} usually costs you {compared.usual.toFixed(2)} points a game (
            {compared.games} earlier games). This time it was {compared.now.toFixed(2)}.
          </p>
        )}
      </div>
      {speech.supported && (
        <div className="row">
          {speech.state === 'idle' ? (
            <button className="btn" onClick={() => speech.speak(text)}>
              <Volume2 size={16} /> Listen to coach
            </button>
          ) : (
            <>
              <button className="btn" onClick={speech.toggle}>
                {speech.state === 'speaking' ? <Pause size={16} /> : <Play size={16} />}{' '}
                {speech.state === 'speaking' ? 'Pause' : 'Continue'}
              </button>
              <button className="btn" onClick={speech.stop}>
                <Square size={16} /> Stop
              </button>
            </>
          )}
        </div>
      )}
      {keys.length > 0 && (
        <section>
          <h3>
            {keys.length === 1 ? 'The moment to learn from' : `The ${keys.length} moments to learn from`}
          </h3>
          <ul className="list">
            {keys.map(({ m, x }) => (
              <li
                key={m.ply}
                className="stack"
                style={{ padding: '0.9rem 0', '--gap': '0.4rem' } as React.CSSProperties}
              >
                <p>
                  <strong className="num">
                    {moveLabel(m.ply, m.color)} {m.san}
                  </strong>{' '}
                  <span className={`c-${m.classification}`}>{CLASS_INFO[m.classification].label}</span>
                  {analysis.turningPoint === m.ply && <span className="dim">, the turning point</span>}
                </p>
                <p>{x.what}</p>
                <div className="row">
                  <button className="btn" onClick={() => onOpen(m.ply)}>
                    Look at it
                  </button>
                  {canRetry(m.ply) && (
                    <button className="btn" onClick={() => onRetry(m.ply)}>
                      Try again
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {s.next && (
        <Link
          className="btn primary"
          style={{ alignSelf: 'flex-start' }}
          to={`/training?focus=${s.next.skill}`}
        >
          {s.next.text}
        </Link>
      )}
      <button
        className="btn ghost"
        style={{ alignSelf: 'flex-start' }}
        aria-expanded={full}
        onClick={() => setFull(!full)}
      >
        {full ? 'Hide full breakdown' : 'Full breakdown'}
      </button>
      {full && (
        <>
          <table className="table num">
            <thead>
              <tr>
                <th>Move quality</th>
                <th>{game.white}</th>
                <th>{game.black}</th>
              </tr>
            </thead>
            <tbody>
              {ORDER.filter((c) => analysis.counts.w[c] || analysis.counts.b[c]).map((c) => (
                <tr key={c}>
                  <td title={CLASS_INFO[c].meaning}>
                    <span
                      className={`c-${c}`}
                      aria-hidden
                      style={{ display: 'inline-block', width: '1.5rem' }}
                    >
                      {CLASS_INFO[c].symbol}
                    </span>
                    {CLASS_INFO[c].label}
                  </td>
                  <td>{analysis.counts.w[c] ?? 0}</td>
                  <td>{analysis.counts.b[c] ?? 0}</td>
                </tr>
              ))}
              {(['opening', 'middlegame', 'endgame'] as const)
                .filter((p) => analysis.phaseAccuracy.w[p] || analysis.phaseAccuracy.b[p])
                .map((p) => (
                  <tr key={p}>
                    <td>{p[0]!.toUpperCase() + p.slice(1)} accuracy</td>
                    {(['w', 'b'] as const).map((c) => (
                      <td key={c}>
                        {analysis.phaseAccuracy[c][p]
                          ? `${Math.round(analysis.phaseAccuracy[c][p]!)}%`
                          : 'Too few moves'}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
          <p className="small dim">
            Accuracy and move labels use this app’s own published formula, so they will not match other sites.
            One game says something about that game, not about you as a player.
            {game.assistance &&
              game.assistance.hints + game.assistance.takebacks + game.assistance.interventions > 0 &&
              ` Help used: ${game.assistance.hints} hints, ${game.assistance.takebacks} takebacks, ${game.assistance.interventions} coach warnings.`}
          </p>
        </>
      )}
    </div>
  );
}
