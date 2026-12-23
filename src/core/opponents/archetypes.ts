import type { ArchetypeId } from '@/types';

export interface Archetype {
  id: ArchetypeId;
  name: string;
  blurb: string;
  /** Centipawn-sized nudges applied to otherwise comparable moves. */
  taste: {
    check: number;
    capture: number;
    towardKing: number;
    castle: number;
    quiet: number;
    trade: number;
    pawnPush: number;
    retreat: number;
  };
  /** Extra book depth in plies and preference for named gambits. */
  bookBonus: number;
  gambit: number;
  /** Multiplier on lapse rate in endgames: below 1 means stronger there. */
  endgameLapse: number;
}

const base = { check: 0, capture: 0, towardKing: 0, castle: 15, quiet: 0, trade: 0, pawnPush: 0, retreat: 0 };

export const ARCHETYPES: Record<ArchetypeId, Archetype> = {
  attacker: {
    id: 'attacker',
    name: 'Tactical attacker',
    blurb: 'Points everything at your king and asks questions later.',
    taste: { ...base, check: 35, capture: 12, towardKing: 28, trade: -30, retreat: -25 },
    bookBonus: 0,
    gambit: 1.6,
    endgameLapse: 1.15,
  },
  defender: {
    id: 'defender',
    name: 'Defensive specialist',
    blurb: 'Tidy, patient and happy to let you overreach.',
    taste: { ...base, castle: 60, quiet: 12, towardKing: -15, trade: 15, retreat: 18, pawnPush: -10 },
    bookBonus: 0,
    gambit: 0.3,
    endgameLapse: 1,
  },
  strategist: {
    id: 'strategist',
    name: 'Positional strategist',
    blurb: 'Improves one piece at a time until you run out of good moves.',
    taste: { ...base, castle: 30, quiet: 22, check: -15, pawnPush: 6 },
    bookBonus: 3,
    gambit: 0.4,
    endgameLapse: 0.9,
  },
  counter: {
    id: 'counter',
    name: 'Counterattacker',
    blurb: 'Absorbs pressure, then hits back where you left a gap.',
    taste: { ...base, castle: 35, capture: 18, towardKing: 10, retreat: 8, trade: -10 },
    bookBonus: 1,
    gambit: 0.8,
    endgameLapse: 1,
  },
  gambiteer: {
    id: 'gambiteer',
    name: 'Gambit enthusiast',
    blurb: 'A pawn is a small price for a good time.',
    taste: { ...base, check: 25, towardKing: 25, pawnPush: 14, trade: -35, capture: -5 },
    bookBonus: 4,
    gambit: 6,
    endgameLapse: 1.2,
  },
  theorist: {
    id: 'theorist',
    name: 'Opening specialist',
    blurb: 'Knows the first dozen moves cold. After that, it is a game.',
    taste: { ...base, castle: 25 },
    bookBonus: 8,
    gambit: 1,
    endgameLapse: 1.1,
  },
  finisher: {
    id: 'finisher',
    name: 'Endgame specialist',
    blurb: 'Trades down at every chance and out-technique you later.',
    taste: { ...base, trade: 45, capture: 8, check: -8, towardKing: -8 },
    bookBonus: 0,
    gambit: 0.4,
    endgameLapse: 0.5,
  },
  opportunist: {
    id: 'opportunist',
    name: 'Opportunist',
    blurb: 'Takes anything that is not nailed down.',
    taste: { ...base, capture: 40, check: 10 },
    bookBonus: 0,
    gambit: 1,
    endgameLapse: 1,
  },
  balanced: {
    id: 'balanced',
    name: 'Balanced competitor',
    blurb: 'No obvious habits. You will have to outplay this one.',
    taste: { ...base },
    bookBonus: 1,
    gambit: 1,
    endgameLapse: 1,
  },
};

export const ARCHETYPE_IDS = Object.keys(ARCHETYPES) as ArchetypeId[];
