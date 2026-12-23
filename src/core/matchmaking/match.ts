import type { ArchetypeId, OpponentProfile } from '@/types';
import { createRng } from '@/utils/rng';
import { ARCHETYPE_IDS } from '../opponents/archetypes';
import { clampElo } from '../opponents/strength';

export interface Band {
  id: string;
  label: string;
  p: number;
  min: number;
  max: number;
}

export const DEFAULT_BANDS: Band[] = [
  { id: 'much-weaker', label: 'Much weaker', p: 0.05, min: -200, max: -120 },
  { id: 'weaker', label: 'Slightly weaker', p: 0.2, min: -120, max: -40 },
  { id: 'even', label: 'Even match', p: 0.45, min: -40, max: 40 },
  { id: 'stronger', label: 'Slightly stronger', p: 0.25, min: 40, max: 120 },
  { id: 'much-stronger', label: 'Much stronger', p: 0.05, min: 120, max: 200 },
];

const FIRST = [
  'Maro',
  'Tilda',
  'Oskar',
  'Yuna',
  'Pavo',
  'Ines',
  'Bram',
  'Sefa',
  'Lior',
  'Noor',
  'Edda',
  'Rafe',
  'Kaia',
  'Domi',
  'Vesna',
  'Ilya',
  'Juno',
  'Teo',
  'Wren',
  'Anouk',
  'Cass',
  'Emre',
  'Hale',
  'Mika',
  'Odile',
  'Quill',
  'Soren',
  'Tamsin',
  'Ulla',
  'Zeno',
];
const LAST = [
  'Rookwell',
  'Pinner',
  'Castellane',
  'Gambrel',
  'Zugmann',
  'Tempo',
  'Fianchi',
  'Blackfile',
  'Outposte',
  'Skewers',
  'Endicott',
  'Prophyl',
  'Kingsley-Side',
  'Passant',
  'Doublet',
  'Backrank',
  'Luft',
  'Trébuchet',
  'Undermine',
  'Windmill',
];

export interface MatchRequest {
  rating: number;
  /** Rating deviation; wider uncertainty widens the draw a little. */
  deviation?: number;
  seed: number;
  archetype?: ArchetypeId | 'random';
  targetElo?: number;
  bands?: Band[];
  recent?: Pick<OpponentProfile, 'archetype' | 'name'>[];
}

export function generateOpponent(q: MatchRequest): OpponentProfile {
  const rng = createRng(q.seed);
  const band = rng.weighted(q.bands ?? DEFAULT_BANDS, (b) => b.p);
  const stretch = 1 + Math.min(0.5, Math.max(0, (q.deviation ?? 80) - 80) / 500);
  const offset = (band.min + rng.next() * (band.max - band.min)) * stretch;
  const elo = clampElo(q.targetElo ?? q.rating + offset);
  const recent = q.recent ?? [];
  const styles = ARCHETYPE_IDS.filter((a) => a !== recent[0]?.archetype);
  const archetype = q.archetype && q.archetype !== 'random' ? q.archetype : rng.pick(styles);
  let name = '';
  for (let i = 0; i < 8; i++) {
    name = `${rng.pick(FIRST)} ${rng.pick(LAST)}`;
    if (!recent.some((r) => r.name === name)) break;
  }
  return {
    name,
    avatarSeed: rng.int(0, 1_000_000),
    elo,
    band: q.targetElo ? 'Chosen strength' : band.label,
    archetype,
    seed: rng.int(1, 2 ** 31),
  };
}
