import { Volume2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CLASS_INFO, explainMove, remark } from '@/core/coaching/coach';
import { moveLabel } from '@/core/chess/game';
import type { Game, MoveAnalysis, PlayerProfile } from '@/types';

/** Says what one move did and why it was good or bad. */
export function MoveCard({
  move,
  hidden,
  game,
  profile,
  upcoming,
  onRetry,
  onReveal,
  onSpeak,
  practise = true,
  children,
}: {
  move?: MoveAnalysis;
  hidden: boolean;
  game: Pick<Game, 'initialFen' | 'moves' | 'playerColor'>;
  profile: PlayerProfile;
  upcoming?: MoveAnalysis;
  onRetry?: () => void;
  onReveal?: () => void;
  onSpeak?: (t: string) => void;
  practise?: boolean;
  /** Buttons that belong to this move. */
  children?: ReactNode;
}) {
  if (!move)
    return (
      <div className="panel">
        <h2>Starting position</h2>
        <p className="dim">
          {upcoming ? `Step forward to see ${upcoming.color === 'w' ? 'White' : 'Black'}’s first move.` : ''}
        </p>
      </div>
    );
  if (hidden)
    return (
      <div className="panel stack">
        <h2>
          {moveLabel(move.ply, move.color)} {move.san} was not your best
        </h2>
        <p>There was something better here. Find it before looking.</p>
        <div className="row">
          {onRetry && (
            <button className="btn primary" onClick={onRetry}>
              Try the position
            </button>
          )}
          <button className="btn" onClick={onReveal}>
            Reveal
          </button>
        </div>
      </div>
    );
  const x = explainMove(move, game, profile.explanation);
  const voice = move.color === game.playerColor ? remark(profile.coachStyle, move) : '';
  const brief = profile.coachStyle === 'minimal';
  return (
    <div className="panel stack" aria-live="polite" style={{ '--gap': '0.75rem' } as React.CSSProperties}>
      <div className="row between" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <h2>
          <span className={`c-${move.classification}`} aria-hidden>
            {CLASS_INFO[move.classification].symbol}{' '}
          </span>
          {x.headline}
        </h2>
        {onSpeak && (
          <button
            className="btn icon ghost"
            onClick={() =>
              onSpeak(
                [x.headline, x.what, x.why, x.instead, x.better, x.spot]
                  .filter(Boolean)
                  .join('. ')
                  .replace(/\.\./g, '.'),
              )
            }
            aria-label="Read this aloud"
          >
            <Volume2 size={18} />
          </button>
        )}
      </div>
      <p>{x.what}</p>
      {!brief && x.why && <p>{x.why}</p>}
      {x.instead && (
        <p>
          <strong>{x.instead}</strong>
        </p>
      )}
      {!brief && x.better && <p>{x.better}</p>}
      {children}
      {x.line && (
        <p className="note num">
          <span className="small dim">{x.line.label}</span>
          <br />
          {x.line.text}
        </p>
      )}
      {!brief && x.spot && <p className="dim">{x.spot}</p>}
      {voice && <p className="dim">“{voice}”</p>}
      {(onRetry || (practise && x.practise)) && (
        <div className="row">
          {onRetry && (
            <button className="btn" onClick={onRetry}>
              Solve it as a puzzle
            </button>
          )}
          {practise && x.practise && (
            <Link className="btn" to={`/training?focus=${x.practise.skill}`}>
              {x.practise.text.replace(/\.$/, '')}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
