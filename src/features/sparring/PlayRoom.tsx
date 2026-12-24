import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Flag,
  FlipVertical2,
  Handshake,
  Lightbulb,
  Undo2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useApp } from '@/app/store';
import { Board, type BoardProps } from '@/components/Board';
import { Captured } from '@/components/Captured';
import { Avatar, Mascot } from '@/components/Mascot';
import { Modal, MoveList, Page } from '@/components/ui';
import { capturedPieces, material, parseBoard } from '@/core/chess/board';
import { START_FEN } from '@/core/chess/game';
import { ARCHETYPES } from '@/core/opponents/archetypes';
import { useRating } from '@/hooks/data';
import type { Color } from '@/types';
import { randomSeed } from '@/utils/rng';
import { rematchOf } from './rematch';
import { remaining, type SessionConfig, useSession } from './session';

const clock = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  if (ms < 10_000) return (ms / 1000).toFixed(1);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function PlayRoom() {
  const s = useSession();
  const [checked, setChecked] = useState(false);
  const [, tick] = useState(0);
  const [resigning, setResigning] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const rating = useRating();
  const autoAnalyze = useApp((a) => a.settings.autoAnalyze);
  const { restore, checkFlag } = s;
  useEffect(() => {
    void restore().then(() => setChecked(true));
  }, [restore]);
  const timed = s.live?.config.timeControl.baseMs != null;
  useEffect(() => {
    if (!timed || s.end) return;
    const t = setInterval(() => {
      checkFlag();
      tick((n) => n + 1);
    }, 100);
    return () => clearInterval(t);
  }, [timed, s.end, checkFlag]);

  // Looking back never touches the game. Any new move or takeback returns to the current position.
  const [view, setView] = useState<{ ply: number; of: number } | null>(null);
  const count = s.live?.moves.length ?? 0;
  const shown = view && view.of === count ? view.ply : count;
  const go = (ply: number) => {
    const p = Math.max(0, Math.min(count, ply));
    setView(p === count ? null : { ply: p, of: count });
  };
  const byKeyboard = useRef(false);
  useEffect(() => {
    const point = () => (byKeyboard.current = false);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Tab') byKeyboard.current = true;
      const to = { ArrowLeft: shown - 1, ArrowRight: shown + 1, Home: 0, End: count }[e.key];
      const el = e.target instanceof Element ? e.target : null;
      if (
        (to === undefined && e.key !== 'f') ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        el?.closest('input, textarea, select, dialog, [role=dialog]')
      )
        return;
      if (to === undefined) return setFlipped((f) => !f);
      // Keyboard players use the arrows to move between squares.
      if (byKeyboard.current && el?.closest('[role=grid]')) return;
      e.preventDefault();
      e.stopPropagation();
      const p = Math.max(0, Math.min(count, to));
      setView(p === count ? null : { ply: p, of: count });
    };
    window.addEventListener('pointerdown', point, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', point, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [shown, count]);
  const liveMoves = s.live?.moves;
  const initialFen = s.live?.config.scenario?.fen ?? START_FEN;
  const { taken, points } = useMemo(() => {
    const boards = [initialFen, ...(liveMoves ?? []).slice(0, shown).map((m) => m.fenAfter)].map(parseBoard);
    return { taken: capturedPieces(boards), points: material(boards.at(-1)!) };
  }, [initialFen, liveMoves, shown]);

  if (!s.live) return checked ? <Navigate to="/sparring" replace /> : null;
  const { config, moves, assistance } = s.live;
  const { opponent, color, scenario } = config;
  const them: Color = color === 'w' ? 'b' : 'w';
  const reveal = !config.blind || !!s.end;
  const turn = s.fen.split(' ')[1] as Color;
  const guided = config.source === 'guided';
  const won = s.end && (s.end.result === '1/2-1/2' ? null : (s.end.result === '1-0') === (color === 'w'));
  const achieved = scenario && s.end && (scenario.goal === 'win' ? won === true : won !== false);

  const marks: NonNullable<BoardProps['marks']> = {};
  const past = shown < count;
  if (!past) {
    s.hint?.squares.forEach((q) => (marks[q] = 'info'));
    s.intervention?.squares.forEach((q) => (marks[q] = 'bad'));
  }
  const arrows: BoardProps['arrows'] =
    !past && s.hint?.move
      ? [{ from: s.hint.move.slice(0, 2), to: s.hint.move.slice(2, 4), tone: 'good' }]
      : [];

  const Clock = ({ side }: { side: Color }) => {
    if (!timed) return null;
    const ms = remaining(s, side);
    const running = !!s.runningSince && turn === side;
    return (
      <span
        className={`clock ${ms < 20_000 ? 'low' : running ? 'running' : ''}`}
        role="timer"
        aria-label={`${side === color ? 'Your' : 'Opponent'} clock`}
      >
        {clock(ms)}
      </span>
    );
  };

  const theirPlate = (
    <div className="plate">
      <Avatar seed={opponent.avatarSeed} name={opponent.name} />
      <div>
        <strong>{opponent.name}</strong>
        <div className="small dim num">
          {reveal
            ? `${ARCHETYPES[opponent.archetype].name}, about ${opponent.elo}`
            : 'Strength and style hidden'}
        </div>
      </div>
      <Captured pieces={taken[color]} color={color} lead={points[them] - points[color]} />
      {s.thinking && !s.end && (
        <span className="small dim" role="status">
          Thinking…
        </span>
      )}
      <Clock side={them} />
    </div>
  );
  const myPlate = (
    <div className="plate">
      <strong>{config.playerName}</strong>
      <span className="small dim num">{config.playerElo}</span>
      <Captured pieces={taken[them]} color={them} lead={points[color] - points[them]} />
      <Clock side={color} />
    </div>
  );
  /** Starts another game in place, from a fresh view. */
  const again = (c: SessionConfig) => {
    setView(null);
    setFlipped(false);
    void s.start(c);
  };

  return (
    <Page title={scenario?.title ?? `Playing ${opponent.name}`} bare>
      <div className="play">
        <div className="board-col">
          {flipped ? myPlate : theirPlate}
          <Board
            fen={past ? (moves[shown - 1]?.fenAfter ?? initialFen) : s.fen}
            orientation={flipped ? them : color}
            movable={
              past || s.end || s.intervention || s.error || (s.thinking && turn === color) ? null : color
            }
            onMove={(uci) => s.userMove(uci)}
            premoves={past ? undefined : s.premoves}
            onPremove={s.premove}
            onCancelPremoves={s.cancelPremoves}
            lastMove={moves[shown - 1]?.uci}
            marks={marks}
            arrows={arrows}
          />
          {flipped ? theirPlate : myPlate}
        </div>
        <div className="side stack" style={{ '--gap': '1.25rem' } as React.CSSProperties}>
          <div
            className="row"
            role="group"
            aria-label="Board controls"
            style={{ '--gap': '0.375rem' } as React.CSSProperties}
          >
            <button className="btn icon" onClick={() => go(0)} disabled={shown === 0} aria-label="First move">
              <ChevronFirst size={18} />
            </button>
            <button
              className="btn icon"
              onClick={() => go(shown - 1)}
              disabled={shown === 0}
              aria-label="Previous move"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              className="btn icon"
              onClick={() => go(shown + 1)}
              disabled={!past}
              aria-label="Next move"
            >
              <ChevronRight size={18} />
            </button>
            <button
              className={`btn icon ${past ? 'primary' : ''}`}
              onClick={() => go(count)}
              disabled={!past}
              aria-label="Latest move"
            >
              <ChevronLast size={18} />
            </button>
            <button
              className="btn icon ghost"
              style={{ marginLeft: 'auto' }}
              onClick={() => setFlipped(!flipped)}
              aria-label="Flip board"
              title="Flip board (F)"
            >
              <FlipVertical2 size={18} />
            </button>
          </div>
          {s.end ? (
            <div className="panel stack" role="status">
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <Mascot size={56} />
                <div>
                  <h2>{won === null ? 'Draw' : won ? 'You won' : 'You lost'}</h2>
                  <p className="dim">
                    By {s.end.reason}, after {Math.ceil(moves.length / 2)}{' '}
                    {moves.length > 2 ? 'moves' : 'move'}.
                  </p>
                </div>
              </div>
              {scenario && (
                <p>
                  {achieved
                    ? 'Goal reached.'
                    : scenario.goal === 'win'
                      ? 'The goal was to win this one. Have another go.'
                      : 'The goal was to hold the draw. Have another go.'}
                </p>
              )}
              {config.blind && (
                <p>
                  {opponent.name} was a {ARCHETYPES[opponent.archetype].name.toLowerCase()} of about{' '}
                  {opponent.elo}. {ARCHETYPES[opponent.archetype].blurb}
                </p>
              )}
              <div className="row">
                {s.saved && (
                  <Link className="btn primary" to={`/games/${s.saved}`}>
                    {autoAnalyze ? 'Go to the review' : 'Open the game'}
                  </Link>
                )}
                {scenario ? (
                  <button className="btn" onClick={() => again(config)}>
                    Play it again
                  </button>
                ) : (
                  <>
                    <button
                      className="btn"
                      onClick={() =>
                        again(rematchOf(config, randomSeed(), rating?.rating ?? config.playerElo))
                      }
                    >
                      Rematch as {them === 'w' ? 'White' : 'Black'}
                    </button>
                    <Link className="btn" to="/sparring">
                      New opponent
                    </Link>
                  </>
                )}
              </div>
              {!s.saved && <p className="dim small">Too short to keep.</p>}
            </div>
          ) : (
            <>
              <p role="status">
                {past && 'Looking back. '}
                {s.error ? '' : turn === color ? 'Your move.' : `${opponent.name} is thinking.`}
                {scenario && (
                  <span className="dim"> Goal: {scenario.goal === 'win' ? 'win' : 'hold the draw'}.</span>
                )}
              </p>
              {s.premoves.length > 0 && (
                <div className="row">
                  <span role="status">
                    {s.premoves.length === 1 ? 'Premove' : 'Premoves'}:{' '}
                    {s.premoves.map((u) => `${u.slice(0, 2)} to ${u.slice(2, 4)}`).join(', ')}
                  </span>
                  <button className="btn" onClick={s.cancelPremoves}>
                    Cancel {s.premoves.length === 1 ? 'premove' : 'premoves'}
                  </button>
                </div>
              )}
              {s.error && (
                <div className="note error stack">
                  <p>{s.error}</p>
                  <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={s.retryOpponent}>
                    Try again
                  </button>
                </div>
              )}
              {s.intervention && (
                <div className="panel stack" role="alertdialog" aria-label="Coach">
                  <p>{s.intervention.text}</p>
                  <div className="row">
                    <button className="btn primary" autoFocus onClick={s.takeback}>
                      Take it back
                    </button>
                    <button className="btn" onClick={s.dismiss}>
                      Play on
                    </button>
                  </div>
                </div>
              )}
              {s.hint && <p className="note gold">{s.hint.text}</p>}
              <div className="row">
                {guided && (
                  <>
                    <button
                      className="btn"
                      onClick={() => {
                        setView(null);
                        void s.askHint();
                      }}
                      disabled={turn !== color || s.busyHint || (s.hint?.level ?? 0) >= 3 || !!s.intervention}
                    >
                      <Lightbulb size={16} /> {s.hint ? 'More help' : 'Hint'}
                    </button>
                    <button
                      className="btn"
                      onClick={s.takeback}
                      disabled={moves.length < 2 || !!s.intervention}
                    >
                      <Undo2 size={16} /> Take back
                    </button>
                  </>
                )}
                <button
                  className="btn"
                  onClick={() => void s.offerDraw()}
                  disabled={s.busyHint || turn !== color || moves.length < 2}
                >
                  <Handshake size={16} /> Offer draw
                </button>
                {moves.length < 2 ? (
                  <button className="btn" onClick={() => void s.abandon()}>
                    Cancel game
                  </button>
                ) : (
                  <button className="btn danger" onClick={() => setResigning(true)}>
                    <Flag size={16} /> Resign
                  </button>
                )}
              </div>
            </>
          )}
          <MoveList
            moves={moves}
            ply={shown}
            onSelect={go}
            startsBlack={scenario?.fen.split(' ')[1] === 'b'}
          />
          {guided && assistance.hints + assistance.takebacks + assistance.interventions > 0 && (
            <p className="small dim">
              Help used: {assistance.hints} hints, {assistance.takebacks} takebacks,{' '}
              {assistance.interventions} warnings. Guided games never change your strength estimate.
            </p>
          )}
        </div>
      </div>
      <Modal open={resigning && !s.end} onClose={() => setResigning(false)} title="Resign this game?">
        <p>It counts as a loss. You can still review it afterwards.</p>
        <div className="row">
          <button
            className="btn danger"
            onClick={() => {
              setResigning(false);
              s.resign();
            }}
          >
            Resign
          </button>
          <button className="btn" onClick={() => setResigning(false)}>
            Keep playing
          </button>
        </div>
      </Modal>
    </Page>
  );
}
