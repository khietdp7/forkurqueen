import { formatScore } from '@/core/engine/score';
import { lineToSan, numberLine } from '@/core/chess/game';
import type { EngineEvaluation } from '@/types';

export function EngineLines({
  evaluation,
  onPlay,
  plies = 8,
}: {
  evaluation: EngineEvaluation | null;
  onPlay?: (uci: string) => void;
  plies?: number;
}) {
  if (!evaluation) return <p className="dim">Waiting for the engine…</p>;
  const first = evaluation.lines[0];
  if (!first?.moves.length) return <p className="dim">The game is over in this position.</p>;
  return (
    <div>
      <ul className="list">
        {evaluation.lines.map((l) => {
          const san = lineToSan(evaluation.fen, l.moves, plies);
          return (
            <li
              key={l.moves[0]}
              className="row num"
              style={{ padding: '0.4rem 0', flexWrap: 'nowrap', alignItems: 'baseline' }}
            >
              <strong style={{ width: '3.2rem', flex: 'none' }}>{formatScore(l.score)}</strong>
              {onPlay ? (
                <button
                  className="btn ghost"
                  style={{
                    justifyContent: 'flex-start',
                    textAlign: 'left',
                    minHeight: 0,
                    padding: '0.1rem 0.4rem',
                    fontWeight: 400,
                  }}
                  onClick={() => onPlay(l.moves[0]!)}
                  title="Play the first move"
                >
                  {numberLine(evaluation.fen, san)}
                </button>
              ) : (
                <span>{numberLine(evaluation.fen, san)}</span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="small dim num">
        {evaluation.engine}, depth {evaluation.depth}, {Math.round(evaluation.nodes / 1000).toLocaleString()}k
        positions
      </p>
    </div>
  );
}
