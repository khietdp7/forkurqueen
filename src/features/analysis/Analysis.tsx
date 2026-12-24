import { Chess } from 'chess.js';
import {
  Bookmark,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Eraser,
  FlipVertical2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '@/app/store';
import { Board } from '@/components/Board';
import { EngineLines } from '@/components/EngineLines';
import { MoveCard } from '@/components/MoveCard';
import { PositionNotes } from '@/components/PositionNotes';
import { Choices, EvalBar, MoveList, Page } from '@/components/ui';
import { gameEnd, playUci, START_FEN, uciOf, validateFen } from '@/core/chess/game';
import { startPosition } from '@/features/sparring/startPosition';
import { useProfile, useRating } from '@/hooks/data';
import { useLiveEval } from '@/hooks/liveEval';
import { useVerdict } from '@/hooks/verdict';
import { splitPgn } from '@/services/importer/pgn';
import { db } from '@/services/storage/db';
import type { Color, GameMove, MoveAnalysis } from '@/types';
import { newId } from '@/utils/rng';

type Preset = 'quick' | 'standard' | 'deep' | 'expert';
const PRESETS: Record<Exclude<Preset, 'expert'>, { nodes: number; lines: number }> = {
  quick: { nodes: 150_000, lines: 1 },
  standard: { nodes: 800_000, lines: 3 },
  deep: { nodes: 5_000_000, lines: 3 },
};
interface Doc {
  start: string;
  moves: GameMove[];
  at: number;
}

export function Analysis() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const notify = useApp((s) => s.notify);
  const profile = useProfile();
  const rating = useRating();
  const given = params.get('fen');
  const [doc, setDoc] = useState<Doc>({
    start: given && !validateFen(given) ? given : START_FEN,
    moves: [],
    at: 0,
  });
  const [flip, setFlip] = useState(false);
  const [on, setOn] = useState(true);
  const [preset, setPreset] = useState<Preset>('standard');
  const [expert, setExpert] = useState({ nodes: 10_000_000, lines: 5, unlimited: false });
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const line = doc.moves.slice(0, doc.at);
  const fen = line.at(-1)?.fenAfter ?? doc.start;
  const over = useMemo(() => gameEnd(new Chess(fen)), [fen]);
  const o =
    preset === 'expert'
      ? { multipv: expert.lines, nodes: expert.nodes, infinite: expert.unlimited }
      : { multipv: PRESETS[preset].lines, nodes: PRESETS[preset].nodes };
  const verdict = useVerdict({ initialFen: doc.start, moves: line }, on);
  const live = useLiveEval({ fen: doc.start, moves: line.map((m) => m.uci) }, { enabled: on && !over, ...o });

  const move = (uci: string) => {
    const c = new Chess(fen);
    const m = playUci(c, uci);
    if (!m) return;
    if (doc.moves[doc.at]?.uci === uciOf(m)) return setDoc({ ...doc, at: doc.at + 1 });
    setDoc({
      ...doc,
      moves: [...line, { ply: doc.at + 1, san: m.san, uci: uciOf(m), fenAfter: c.fen() }],
      at: doc.at + 1,
    });
  };
  /** Swaps the last move for the better one and lines up how it continues. */
  const instead = (v: MoveAnalysis) => {
    const kept = doc.moves.slice(0, doc.at - 1);
    const c = new Chess(kept.at(-1)?.fenAfter ?? doc.start);
    const moves = [...kept];
    for (const u of v.altLines[0]?.uci ?? []) {
      const m = playUci(c, u);
      if (!m) break;
      moves.push({ ply: moves.length + 1, san: m.san, uci: u, fenAfter: c.fen() });
    }
    setDoc({ ...doc, moves, at: doc.at });
  };
  const load = () => {
    const text = input.trim();
    setError('');
    if (/^[pnbrqkPNBRQK1-8/]{15,}/.test(text)) {
      const full =
        text.split(/\s+/).length < 4
          ? `${text.split(/\s+/)[0]} ${text.split(/\s+/)[1] ?? 'w'} - - 0 1`
          : text;
      const bad = validateFen(full);
      if (bad) return setError(bad);
      setDoc({ start: new Chess(full).fen(), moves: [], at: 0 });
      return setInput('');
    }
    try {
      const c = new Chess();
      c.loadPgn(splitPgn(text)[0] ?? text);
      const h = c.history({ verbose: true });
      if (!h.length) throw new Error();
      setDoc({
        start: h[0]!.before,
        moves: h.map((m, i) => ({ ply: i + 1, san: m.san, uci: uciOf(m), fenAfter: m.after })),
        at: 0,
      });
      setInput('');
    } catch {
      setError('This is neither a FEN position nor a readable PGN game.');
    }
  };
  const go = (at: number) => setDoc({ ...doc, at: Math.max(0, Math.min(doc.moves.length, at)) });
  const orientation: Color = flip ? 'b' : 'w';
  const best = live.evaluation?.lines[0];

  return (
    <Page
      title="Free analysis"
      intro="Move pieces for either side. For positions and finished games only, never a game in progress."
      bare
    >
      <div className="play">
        <div className="board-col">
          <div className="board-wrap">
            <EvalBar score={on ? (best?.score ?? null) : null} orientation={orientation} />
            <Board
              fen={fen}
              orientation={orientation}
              movable="both"
              onMove={move}
              lastMove={line.at(-1)?.uci}
              arrows={
                on && best?.moves[0]
                  ? [{ from: best.moves[0].slice(0, 2), to: best.moves[0].slice(2, 4), tone: 'good' }]
                  : []
              }
            />
          </div>
          <div className="row between" style={{ marginTop: '0.75rem' }}>
            <div className="row" style={{ '--gap': '0.25rem' } as React.CSSProperties}>
              <button className="btn icon" onClick={() => go(0)} aria-label="Start">
                <ChevronFirst size={18} />
              </button>
              <button className="btn icon" onClick={() => go(doc.at - 1)} aria-label="Previous move">
                <ChevronLeft size={18} />
              </button>
              <button className="btn icon" onClick={() => go(doc.at + 1)} aria-label="Next move">
                <ChevronRight size={18} />
              </button>
              <button className="btn icon" onClick={() => go(doc.moves.length)} aria-label="End">
                <ChevronLast size={18} />
              </button>
            </div>
            <div className="row" style={{ '--gap': '0.25rem' } as React.CSSProperties}>
              <button
                className="btn icon ghost"
                aria-label="Save position"
                title="Save position"
                onClick={() =>
                  profile &&
                  void db.positions
                    .put({
                      id: newId(),
                      profileId: profile.id,
                      fen,
                      label: 'From free analysis',
                      kind: 'saved',
                      createdAt: Date.now(),
                    })
                    .then(() => notify('Position saved to your collection.'))
                }
              >
                <Bookmark size={18} />
              </button>
              <button
                className="btn icon ghost"
                aria-label="Flip board"
                title="Flip board"
                onClick={() => setFlip(!flip)}
              >
                <FlipVertical2 size={18} />
              </button>
              <button
                className="btn icon ghost"
                aria-label="Reset board"
                title="Reset board"
                onClick={() => setDoc({ start: START_FEN, moves: [], at: 0 })}
              >
                <Eraser size={18} />
              </button>
            </div>
          </div>
        </div>
        <div className="side stack" style={{ '--gap': '1.25rem' } as React.CSSProperties}>
          <label className="check">
            <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> Show the engine’s
            view
          </label>
          {on && verdict.pending && (
            <p className="dim" role="status">
              Checking {line.at(-1)?.san}…
            </p>
          )}
          {on && verdict.move && profile && (
            <MoveCard
              move={verdict.move}
              hidden={false}
              game={{ initialFen: doc.start, moves: line, playerColor: null }}
              profile={profile}
              practise={false}
            >
              {verdict.move.bestUci !== verdict.move.uci && verdict.move.loss >= 0.02 && (
                <div className="row">
                  <button className="btn" onClick={() => instead(verdict.move!)}>
                    Play {verdict.move.bestSan} instead
                  </button>
                </div>
              )}
            </MoveCard>
          )}
          {on && (
            <>
              <Choices
                label="Depth"
                value={preset}
                onChange={setPreset}
                options={[
                  { value: 'quick', label: 'Quick' },
                  { value: 'standard', label: 'Standard' },
                  { value: 'deep', label: 'Deep' },
                  { value: 'expert', label: 'Expert' },
                ]}
              />
              {preset === 'expert' && (
                <div className="stack">
                  <label className="field">
                    <span className="num">
                      Search up to {(expert.nodes / 1e6).toLocaleString()} million positions
                    </span>
                    <input
                      type="range"
                      min={1}
                      max={100}
                      value={expert.nodes / 1e6}
                      disabled={expert.unlimited}
                      onChange={(e) => setExpert({ ...expert, nodes: Number(e.target.value) * 1e6 })}
                    />
                  </label>
                  <label className="field">
                    <span className="num">
                      {expert.lines} {expert.lines === 1 ? 'line' : 'lines'}
                    </span>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      value={expert.lines}
                      onChange={(e) => setExpert({ ...expert, lines: Number(e.target.value) })}
                    />
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={expert.unlimited}
                      onChange={(e) => setExpert({ ...expert, unlimited: e.target.checked })}
                    />{' '}
                    No limit. Search until I move on
                  </label>
                  <p className="small dim">
                    Long searches use a full processor core and will drain a battery.
                  </p>
                </div>
              )}
              {over ? (
                <p>The game is over: {over.reason}.</p>
              ) : live.error ? (
                <p className="bad">{live.error}</p>
              ) : (
                <EngineLines evaluation={live.evaluation} onPlay={move} plies={10} />
              )}
            </>
          )}
          {!on && <p className="dim">Think it through first, then switch the engine back on.</p>}
          {doc.moves.length > 0 && (
            <MoveList
              moves={doc.moves}
              ply={doc.at}
              onSelect={go}
              startsBlack={doc.start.split(' ')[1] === 'b'}
            />
          )}
          <PositionNotes fen={fen} />
          <form
            className="stack"
            style={{ '--gap': '0.5rem' } as React.CSSProperties}
            onSubmit={(e) => {
              e.preventDefault();
              load();
            }}
          >
            <label className="field">
              <span>Load a FEN position or a PGN game</span>
              <textarea
                className="input"
                rows={3}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                spellCheck={false}
              />
            </label>
            {error && (
              <p className="note error" role="alert">
                {error}
              </p>
            )}
            <div className="row">
              <button className="btn" disabled={!input.trim()}>
                Load
              </button>
              {profile && rating && !over && (
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    void startPosition({
                      id: 'free',
                      title: 'From your analysis board',
                      fen,
                      goal: 'win',
                      elo: rating.rating,
                      profile,
                      playerElo: rating.rating,
                    }).then(() => nav('/sparring/play'))
                  }
                >
                  Play from here
                </button>
              )}
            </div>
          </form>
          <details className="small dim">
            <summary style={{ cursor: 'pointer' }}>Position code (FEN)</summary>
            <code style={{ overflowWrap: 'anywhere', userSelect: 'all' }}>{fen}</code>
          </details>
        </div>
      </div>
    </Page>
  );
}
