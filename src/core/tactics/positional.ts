import type { Color } from '@/types';
import { fileOf, other, parseBoard, rankOf, toName } from '../chess/board';
import { pawnShield } from './motifs';

export interface PositionalFeatures {
  passed: string[];
  isolated: string[];
  doubledFiles: string[];
  shield: number;
  undeveloped: number;
}

export function positionalFeatures(fen: string, color: Color): PositionalFeatures {
  const b = parseBoard(fen);
  const pawns = (c: Color) => b.flatMap((p, s) => (p?.type === 'p' && p.color === c ? [s] : []));
  const mine = pawns(color);
  const theirs = pawns(other(color));
  const dir = color === 'w' ? 1 : -1;
  const near = (a: number, x: number) => Math.abs(fileOf(a) - fileOf(x));
  const home = color === 'w' ? 0 : 7;
  return {
    passed: mine
      .filter((s) => !theirs.some((t) => near(s, t) <= 1 && (rankOf(t) - rankOf(s)) * dir > 0))
      .map(toName),
    isolated: mine.filter((s) => !mine.some((t) => near(s, t) === 1)).map(toName),
    doubledFiles: [...'abcdefgh'].filter((_, f) => mine.filter((s) => fileOf(s) === f).length > 1),
    shield: pawnShield(b, color),
    undeveloped: b.filter(
      (p, s) => p?.color === color && (p.type === 'n' || p.type === 'b') && rankOf(s) === home,
    ).length,
  };
}

export const openFiles = (fen: string): string[] => {
  const b = parseBoard(fen);
  return [...'abcdefgh'].filter((_, f) => !b.some((p, s) => p?.type === 'p' && fileOf(s) === f));
};
