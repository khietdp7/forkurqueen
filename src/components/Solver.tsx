import { Chess } from 'chess.js';
import { ArrowRight, Eye, Lightbulb, RotateCcw } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { parseBoard, PIECE_NAME, toIndex, turnOf } from '@/core/chess/board';
import { lineToSan, numberLine, playUci } from '@/core/chess/game';
import { fromFen } from '@/core/engine/position';
import { expectedScore } from '@/core/engine/score';
import { threatsAgainst } from '@/core/tactics/motifs';
import { SKILLS } from '@/core/player-model/evidence';
import { recordAttempt } from '@/features/training/record';
import { engine } from '@/services/runtime';
import type { Exercise } from '@/types';
import { cue } from '@/utils/sound';
import { Board, type BoardProps } from './Board';

export interface SolveResult {
  correct: boolean;
  hints: number;
}

interface Props {
  exercise: Exercise;
  profileId: string;
  sessionId?: string;
  /** Show the theme up front (easier) or keep it hidden until solved. */
  labelled?: boolean;
  /** Ask for the opponent's threat before the move. */
  threatFirst?: boolean;
  header?: ReactNode;
  footer?: ReactNode;
  nextLabel?: string;
  onNext?: (r: SolveResult) => void;
  onResult?: (r: SolveResult) => void;
}

const TASK: Record<Exercise['kind'], string> = {
  'best-move': 'Find the strongest move.',
  defense: 'Things are difficult. Find the move that holds.',
  threat: 'Find the threat, then answer it.',
};

/** Interactive exercise used by training, puzzles, retries and the collection. */
export function Solver({
  exercise: ex,
  profileId,
  sessionId,
  labelled = false,
  threatFirst = false,
  header,
  footer,
  nextLabel = 'Next',
  onNext,
  onResult,
}: Props) {
  const side = turnOf(ex.fen);
  const [fen, setFen] = useState(ex.fen);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<
    'threat' | 'solving' | 'checking' | 'replying' | 'wrong' | 'solved' | 'shown'
  >('solving');
  const [hints, setHints] = useState(0);
  const [last, setLast] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [refutation, setRefutation] = useState<string | null>(null);
  const [marks, setMarks] = useState<BoardProps['marks']>({});
  const result = useRef<SolveResult | null>(null);
  const started = useRef(Date.now());
  const alive = useRef(true);
  const threats = useMemo(
    () =>
      threatFirst ? threatsAgainst(ex.fen, side).filter((t) => t.kind === 'capture' && t.gain >= 1) : [],
    [ex.fen, side, threatFirst],
  );

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (threats.length) setStatus('threat');
  }, [threats]);

  const settle = (correct: boolean, used = hints) => {
    if (result.current) return;
    result.current = { correct, hints: used };
    void recordAttempt(profileId, ex, {
      correct,
      hints: used,
      ms: Date.now() - started.current,
      labelled,
      sessionId,
    });
    onResult?.(result.current);
  };

  const advance = (uci: string) => {
    const c = new Chess(fen);
    playUci(c, uci);
    setFen(c.fen());
    setLast(uci);
    setMarks({ [uci.slice(2, 4)]: 'good' });
    const reply = ex.solution[step + 1];
    // An equally good alternative ends the exercise: the stored line no longer applies.
    if (uci !== ex.solution[step] || !reply || !ex.solution[step + 2]) {
      setStatus('solved');
      cue('good');
      settle(true);
      return;
    }
    setStatus('replying');
    cue('move');
    setTimeout(() => {
      if (!alive.current) return;
      playUci(c, reply);
      setFen(c.fen());
      setLast(reply);
      setMarks({});
      setStep(step + 2);
      setFeedback('Good. Keep going.');
      setStatus('solving');
    }, 550);
  };

  const answer = async (uci: string, san: string) => {
    setRefutation(null);
    setFeedback('');
    const after = new Chess(fen);
    playUci(after, uci);
    if (uci === ex.solution[step] || (step === 0 && ex.accepted.includes(uci)) || after.isCheckmate())
      return advance(uci);
    // Not the stored answer: let the engine decide whether it is equally good before saying no.
    const before = fen;
    setFen(after.fen());
    setLast(uci);
    setStatus('checking');
    try {
      const best = await engine.evaluate(fromFen(before), { nodes: 120_000, multipv: 1, priority: 0 });
      const mine = await engine.evaluate(fromFen(after.fen()), { nodes: 120_000, multipv: 1, priority: 0 });
      if (!alive.current) return;
      const loss = expectedScore(best.lines[0]!.score, side) - expectedScore(mine.lines[0]!.score, side);
      const mateMissed =
        best.lines[0]!.score.kind === 'mate' &&
        best.lines[0]!.score.winner === side &&
        mine.lines[0]!.score.kind !== 'mate';
      if (loss < 0.025 && !mateMissed && uci !== ex.playedUci) {
        setStatus('solved');
        setMarks({ [uci.slice(2, 4)]: 'good' });
        setFeedback(`${san} is not the move we had in mind, but the engine rates it just as highly.`);
        cue('good');
        settle(true);
        return;
      }
      const line = lineToSan(after.fen(), mine.lines[0]!.moves, 4);
      setRefutation(line.length ? numberLine(after.fen(), line) : null);
    } catch {
      if (!alive.current) return;
    }
    setStatus('wrong');
    setMarks({ [uci.slice(2, 4)]: 'bad' });
    setFeedback(
      uci === ex.playedUci
        ? `${san} is what you played in the game. The same reply works again.`
        : `${san} does not work here.`,
    );
    cue('bad');
    settle(false);
  };

  const retry = () => {
    const c = new Chess(ex.fen);
    ex.solution.slice(0, step).forEach((u) => playUci(c, u));
    setFen(c.fen());
    setLast(step ? ex.solution[step - 1]! : null);
    setMarks({});
    setRefutation(null);
    setFeedback('');
    setStatus('solving');
  };

  const target = ex.solution[step]!;
  const hint = () => {
    const n = hints + 1;
    setHints(n);
    const p = parseBoard(fen)[toIndex(target.slice(0, 2))];
    if (n === 1) {
      const threat = threatsAgainst(fen, side)[0];
      const theme = ex.themes.find((t) => !['opening', 'middlegame', 'endgame', 'quiet move'].includes(t));
      setFeedback(
        ex.kind === 'defense' && threat
          ? threat.kind === 'mate'
            ? 'You are facing a mate threat.'
            : `Your ${threat.piece} on ${threat.square} is under fire.`
          : theme && theme !== ex.skill
            ? `Think about this idea: ${theme}.`
            : ex.themes.includes('quiet move')
              ? 'The best move is not a capture or a check.'
              : 'Look at every check and capture first.',
      );
    } else {
      setMarks({ [target.slice(0, 2)]: 'info' });
      setFeedback(`The ${p ? PIECE_NAME[p.type] : 'piece'} on ${target.slice(0, 2)} is the one to move.`);
    }
  };
  const show = () => {
    settle(false);
    const c = new Chess(ex.fen);
    ex.solution.slice(0, step).forEach((u) => playUci(c, u));
    const line = lineToSan(c.fen(), ex.solution.slice(step));
    setFeedback(`The answer is ${numberLine(c.fen(), line)}.`);
    playUci(c, target);
    setFen(c.fen());
    setLast(target);
    setRefutation(null);
    setMarks({ [target.slice(2, 4)]: 'good' });
    setStatus('shown');
  };

  const pick = (sq: string) => {
    const ok = threats.some((t) => t.square === sq);
    const p = parseBoard(ex.fen)[toIndex(sq)];
    setMarks(ok ? { [sq]: 'bad' } : {});
    if (ok) {
      setFeedback(`Right, the ${PIECE_NAME[p!.type]} on ${sq} is in danger. Now find your move.`);
      setStatus('solving');
      cue('good');
    } else {
      setHints((h) => h + 1);
      setFeedback(
        p?.color === side
          ? `The ${PIECE_NAME[p.type]} on ${sq} is safe for now. Look again.`
          : 'Click one of your own pieces.',
      );
    }
  };

  const finished = status === 'solved' || status === 'shown';
  const playedSan = ex.playedUci ? lineToSan(ex.fen, [ex.playedUci])[0] : null;
  return (
    <div className="play">
      <div className="board-col">
        <Board
          fen={fen}
          orientation={side}
          movable={status === 'solving' ? side : null}
          onMove={(u, s) => void answer(u, s)}
          onPick={status === 'threat' ? pick : undefined}
          lastMove={last}
          marks={marks}
          arrows={
            status === 'shown' ? [{ from: target.slice(0, 2), to: target.slice(2, 4), tone: 'good' }] : []
          }
        />
      </div>
      <div className="side stack">
        {header}
        <div className="panel stack" aria-live="polite">
          <div>
            <h2>
              {status === 'threat'
                ? 'What is your opponent threatening?'
                : status === 'solved'
                  ? 'Solved'
                  : status === 'wrong'
                    ? 'Not this time'
                    : status === 'shown'
                      ? 'Here is how it goes'
                      : `${side === 'w' ? 'White' : 'Black'} to move`}
            </h2>
            {status === 'threat' && <p className="dim">Click the piece of yours that is in danger.</p>}
            {['solving', 'replying', 'checking'].includes(status) && (
              <p className="dim">
                {status === 'checking' ? 'Checking your move with the engine…' : TASK[ex.kind]}
              </p>
            )}
          </div>
          {feedback && <p>{feedback}</p>}
          {refutation && status === 'wrong' && <p className="note error num">{refutation}</p>}
          {status === 'solved' && playedSan && (
            <p className="note gold">In the game you played {playedSan}. You just beat your past self.</p>
          )}
          {(labelled || finished) && (
            <div className="row">
              <span className="tag">{SKILLS[ex.skill].name}</span>
              {ex.themes
                .filter((t) => t !== ex.skill)
                .map((t) => (
                  <span className="tag" key={t}>
                    {t}
                  </span>
                ))}
              <span className="tag num">Difficulty {ex.rating}</span>
            </div>
          )}
          <div className="row">
            {status === 'wrong' && (
              <button className="btn primary" onClick={retry}>
                <RotateCcw size={16} /> Try again
              </button>
            )}
            {status === 'solving' && hints < 2 && (
              <button className="btn" onClick={hint}>
                <Lightbulb size={16} /> Hint
              </button>
            )}
            {(status === 'solving' || status === 'wrong') && (
              <button className="btn" onClick={show}>
                <Eye size={16} /> Show solution
              </button>
            )}
            {finished && onNext && (
              <button
                className="btn primary"
                autoFocus
                onClick={() => onNext(result.current ?? { correct: false, hints })}
              >
                {nextLabel} <ArrowRight size={16} />
              </button>
            )}
          </div>
        </div>
        {footer}
      </div>
    </div>
  );
}
