import { useMemo } from 'react';
import { turnOf } from '@/core/chess/board';
import { openFiles, positionalFeatures } from '@/core/tactics/positional';
import { threatsAgainst } from '@/core/tactics/motifs';
import type { Color } from '@/types';

const list = (v: string[]) => (v.length > 1 ? `${v.slice(0, -1).join(', ')} and ${v.at(-1)}` : v[0]);

/** Facts read straight off the board. No judgement beyond what geometry supports. */
export function positionFacts(fen: string): string[] {
  const out: string[] = [];
  const turn = turnOf(fen);
  const name = (c: Color) => (c === 'w' ? 'White' : 'Black');
  const threats = threatsAgainst(fen, turn);
  for (const t of threats.slice(0, 2))
    out.push(
      t.kind === 'mate'
        ? `${name(turn)} has to stop a mate threat on ${t.square}.`
        : `${name(turn)}’s ${t.piece} on ${t.square} can be won by exchange.`,
    );
  for (const c of ['w', 'b'] as Color[]) {
    const f = positionalFeatures(fen, c);
    if (f.passed.length)
      out.push(
        `${name(c)} has ${f.passed.length === 1 ? 'a passed pawn' : 'passed pawns'} on ${list(f.passed)}.`,
      );
    if (f.isolated.length && f.isolated.length <= 3)
      out.push(
        `${name(c)}’s ${f.isolated.length === 1 ? 'pawn' : 'pawns'} on ${list(f.isolated)} ${f.isolated.length === 1 ? 'has' : 'have'} no pawn support.`,
      );
    if (f.doubledFiles.length)
      out.push(
        `${name(c)} has doubled pawns on the ${list(f.doubledFiles)}-file${f.doubledFiles.length > 1 ? 's' : ''}.`,
      );
    if (f.undeveloped >= 3) out.push(`${name(c)} still has ${f.undeveloped} minor pieces at home.`);
  }
  const open = openFiles(fen);
  if (open.length && open.length <= 3)
    out.push(`Open ${open.length === 1 ? 'file' : 'files'}: ${list(open)}.`);
  return out;
}

export function PositionNotes({ fen }: { fen: string }) {
  const facts = useMemo(() => positionFacts(fen), [fen]);
  if (!facts.length) return null;
  return (
    <details>
      <summary style={{ cursor: 'pointer' }}>What stands out on the board</summary>
      <ul className="stack dim" style={{ '--gap': '0.3rem', marginTop: '0.5rem' } as React.CSSProperties}>
        {facts.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
    </details>
  );
}
