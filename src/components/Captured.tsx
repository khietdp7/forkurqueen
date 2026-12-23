import { useApp } from '@/app/store';
import { PIECE_NAME } from '@/core/chess/board';
import type { Color, PieceType } from '@/types';
import { pieceUrl } from './Board';

/** Pieces one player has taken, with their lead in points when they are ahead. */
export function Captured({ pieces, color, lead }: { pieces: PieceType[]; color: Color; lead: number }) {
  const set = useApp((s) => s.settings.pieces);
  const groups = (['q', 'r', 'b', 'n', 'p'] as const)
    .map((type) => ({ type, n: pieces.filter((p) => p === type).length }))
    .filter((g) => g.n);
  const label = [
    groups.length
      ? `Captured: ${groups.map((g) => `${g.n} ${PIECE_NAME[g.type]}${g.n > 1 ? 's' : ''}`).join(', ')}.`
      : 'No captures.',
    lead > 0 ? `Ahead by ${lead}.` : '',
  ].join(' ');
  return (
    <div className="captured" role="img" aria-label={label.trim()}>
      {groups.length > 0 && (
        <div className="taken">
          {groups.map((g) => (
            <span key={g.type}>
              {Array.from({ length: g.n }, (_, i) => (
                <i key={i} style={{ backgroundImage: pieceUrl(set, color, g.type) }} />
              ))}
            </span>
          ))}
        </div>
      )}
      {lead > 0 && <b className="num">+{lead}</b>}
    </div>
  );
}
