/**
 * Deterministic coaching. Every sentence is filled from a checked observation;
 * when no cause was verified the text says so and shows the engine line instead.
 */
import type {
  CoachStyle,
  ExplanationLevel,
  Game,
  GameAnalysis,
  Motif,
  MoveAnalysis,
  MoveClass,
  PieceType,
  SkillId,
} from '@/types';
import { PIECE_NAME } from '../chess/board';
import { fenBefore, numberLine, opponentOf, resultFor } from '../chess/game';
import { formatScore } from '../engine/score';
import { ideaOf } from '../tactics/idea';
import { describePurpose, purposeOf } from '../tactics/purpose';
import { SKILLS, skillOfMistake } from '../player-model/evidence';

export const CLASS_INFO: Record<MoveClass, { label: string; symbol: string; meaning: string }> = {
  brilliant: {
    label: 'Brilliant',
    symbol: '!!',
    meaning: 'A sound piece sacrifice that was clearly the strongest move, confirmed by a deeper search.',
  },
  great: { label: 'Great', symbol: '!', meaning: 'The only move that kept this result in reach.' },
  best: { label: 'Best', symbol: '★', meaning: 'The engine’s first choice, or indistinguishable from it.' },
  excellent: { label: 'Excellent', symbol: '✓', meaning: 'Practically as good as the best move.' },
  good: { label: 'Good', symbol: '·', meaning: 'A sensible move that gives up very little.' },
  book: { label: 'Book', symbol: '≡', meaning: 'A known opening move.' },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!', meaning: 'Gives up a little of your expected result.' },
  mistake: { label: 'Mistake', symbol: '?', meaning: 'Noticeably lowers your chances.' },
  blunder: { label: 'Blunder', symbol: '??', meaning: 'Changes the likely result of the game.' },
  miss: { label: 'Missed chance', symbol: '×', meaning: 'The opponent slipped and the chance went unused.' },
  forced: { label: 'Forced', symbol: '□', meaning: 'The only legal move.' },
};

export const MOTIF_INFO: Record<Motif, { name: string; does: string; spot: string }> = {
  hanging: {
    name: 'loose piece',
    does: 'wins a piece that was not protected well enough',
    spot: 'Before each move, count attackers and defenders on every piece that is under attack.',
  },
  fork: {
    name: 'fork',
    does: 'attacks two things at once, and only one can be saved',
    spot: 'Look for enemy pieces a knight’s jump apart, or on the same line as the king.',
  },
  pin: {
    name: 'pin',
    does: 'freezes a piece because something more valuable stands behind it',
    spot: 'When two pieces share a line, check whether a bishop, rook or queen can join that line.',
  },
  skewer: {
    name: 'skewer',
    does: 'forces the valuable piece in front to move and takes the one behind',
    spot: 'A king or queen with something behind it on the same line is a target.',
  },
  discovered: {
    name: 'discovered attack',
    does: 'moves one piece to unleash another behind it',
    spot: 'Notice your own pieces standing in front of your bishops, rooks and queen.',
  },
  trapped: {
    name: 'trapped piece',
    does: 'attacks a piece that has no safe square left',
    spot: 'Ask of every advanced piece: if it is attacked, where does it go?',
  },
  'removed-defender': {
    name: 'removed defender',
    does: 'takes the piece that was holding something else together',
    spot: 'When something is protected exactly once, look at the protector.',
  },
  'back-rank': {
    name: 'back-rank mate',
    does: 'mates a king boxed in by its own pawns',
    spot: 'If your king has no way off the back rank, make one before the heavy pieces arrive.',
  },
  mate: {
    name: 'mating attack',
    does: 'leads to forced checkmate',
    spot: 'When the king is short of squares, look at every check first.',
  },
  'bad-trade': {
    name: 'bad trade',
    does: 'gives up more than it gets',
    spot: 'Play out the whole exchange in your head and add it up before starting it.',
  },
  promotion: {
    name: 'promotion',
    does: 'turns a pawn into a new queen',
    spot: 'With a pawn near the end, count whether anything can stop it.',
  },
};

export interface Explanation {
  headline: string;
  /** What happened. */
  what: string;
  /** Why it mattered / what the opponent had. */
  why: string;
  /** What to play instead. */
  instead?: string;
  /** What the better move does. */
  better?: string;
  /** How to recognise it. */
  spot?: string;
  practise?: { skill: SkillId; text: string };
  line?: { label: string; text: string };
  uncertain: boolean;
}

const a = (p?: PieceType) => (p ? PIECE_NAME[p] : 'piece');
const pawns = (n: number) => (n >= 1.5 ? `${Math.round(n)} pawns’ worth of material` : 'a pawn');

const chance = (e: number) =>
  e >= 0.9
    ? 'winning'
    : e >= 0.7
      ? 'much better'
      : e >= 0.57
        ? 'slightly better'
        : e > 0.43
          ? 'about equal'
          : e > 0.3
            ? 'slightly worse'
            : e > 0.1
              ? 'much worse'
              : 'losing';

function shift(m: MoveAnalysis, who: string): string {
  const [x, y] = [chance(m.expectedBefore), chance(m.expectedAfter)];
  return x === y
    ? `${who} position got worse, though it is still ${y}.`
    : `${who} position went from ${x} to ${y}.`;
}

export function explainMove(
  m: MoveAnalysis,
  game: Pick<Game, 'initialFen' | 'moves' | 'playerColor'>,
  level: ExplanationLevel,
): Explanation {
  const mine = game.playerColor === null || game.playerColor === m.color;
  // When nobody in the game is the player, the sides go by their colours.
  const neutral = game.playerColor === null;
  const [mover, rival] = m.color === 'w' ? ['White', 'Black'] : ['Black', 'White'];
  const Your = neutral ? `${mover}’s` : mine ? 'Your' : 'Their';
  const your = neutral ? Your : Your.toLowerCase();
  const opp = neutral ? rival! : mine ? 'your opponent' : 'you';
  const verb = (singular: string, plural: string) => (neutral ? `${mover} is` : mine ? singular : plural);
  const fen = fenBefore(game, m.ply);
  const info = CLASS_INFO[m.classification];
  const c = m.cause;
  const reply = m.replyLine[0];
  const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
  const best = m.bestSan && m.bestUci !== m.uci ? m.bestSan : null;
  const numbers =
    level === 'advanced' ? ` (${formatScore(m.scoreBefore)} to ${formatScore(m.scoreAfter)})` : '';

  if (!c) {
    const ev = m.events[0];
    const motif = ev && ev.confidence === 'verified' ? MOTIF_INFO[ev.motif] : null;
    const good = ['brilliant', 'great', 'best', 'excellent'].includes(m.classification);
    const idea = ideaOf(fen, [m.uci, ...m.replyUci], game.moves[m.ply - 2]?.uci.slice(2, 4));
    const does =
      idea === 'is checkmate'
        ? 'Checkmate. The game is over.'
        : good && motif
          ? `It ${motif.does}.`
          : idea
            ? `It ${idea}.`
            : '';
    const lead = ['brilliant', 'great', 'miss', 'forced'].includes(m.classification)
      ? info.meaning
      : m.classification === 'book'
        ? 'A known opening move.'
        : '';
    const e = m.expectedAfter;
    const standing =
      idea === 'is checkmate'
        ? ''
        : chance(e) === 'about equal'
          ? 'The game is about equal.'
          : `${neutral ? `${mover} is` : mine ? 'You are' : 'They are'} ${chance(e)}.`;
    const only =
      ['brilliant', 'great'].includes(m.classification) && m.altLines[1]
        ? `The next best option, ${m.altLines[1].san[0]}, was clearly weaker.`
        : '';
    const alternative = best && m.classification === 'good' ? ideaOf(fen, m.altLines[0]?.uci ?? []) : null;
    return {
      headline:
        `${m.san} is ${m.classification === 'book' ? 'a book move' : m.classification === 'forced' ? 'the only legal move' : m.classification === 'miss' ? 'a missed chance' : `${/^[aeiou]/i.test(info.label) ? 'an' : 'a'} ${info.label.toLowerCase()} move`}`.replace(
          'a best move',
          'the best move',
        ),
      what:
        [lead, does].filter(Boolean).join(' ') ||
        'A quiet move. The engine finds nothing clearly better, and no single fact on the board explains why.',
      why: [only, standing].filter(Boolean).join(' '),
      instead: best && m.classification === 'good' ? `${best} was slightly more accurate.` : undefined,
      better: alternative ? `${best} ${alternative}.` : undefined,
      line:
        level !== 'beginner' && m.replyLine.length
          ? {
              label: 'Likely continuation',
              text: numberLine(game.moves[m.ply - 1]!.fenAfter, m.replyLine.slice(0, 6)),
            }
          : undefined,
      uncertain: false,
    };
  }

  const motif = c.motif ? MOTIF_INFO[c.motif] : null;
  let what = '';
  let why = shift(m, Your);
  let spot = motif?.spot;
  let uncertain = false;
  const inMoves = (n?: number) => (n === 1 ? 'in one move' : `in ${n} moves`);

  switch (c.kind) {
    case 'allowed-mate':
      what = `After ${m.san}, ${opp} can force checkmate ${inMoves(c.mateIn)}, starting with ${reply}.`;
      why =
        c.motif === 'back-rank'
          ? `${Your} king is boxed in behind its own pawns.`
          : `${Your} king has run out of safe squares.`;
      spot = motif?.spot;
      break;
    case 'missed-mate':
      what = `There was a forced checkmate ${inMoves(c.mateIn)}, starting with ${best}.`;
      why = `${m.san} lets the king escape. ${shift(m, Your)}`;
      break;
    case 'moved-into-capture':
      what = `${m.san} puts the ${a(c.piece)} on ${c.squares[0]}, where ${c.line[0]} wins it.`;
      why = `It costs ${pawns(c.material ?? 0)}. ${shift(m, Your)}`;
      spot = 'Before letting go of a piece, ask what can capture it on its new square.';
      break;
    case 'bad-trade':
      what = `The exchange on ${c.squares[0]} does not add up: after ${reply}, ${verb('you are', 'they are')} down ${pawns(c.material ?? 0)}.`;
      spot = MOTIF_INFO['bad-trade'].spot;
      break;
    case 'ignored-threat':
      what = `${Your} ${a(c.piece)} on ${c.squares[0]} was already under threat, and ${m.san} does not help it.`;
      why = `${cap(opp)} can play ${reply} and win ${pawns(c.material ?? 0)}.`;
      spot = `Start every turn with one question: what does ${mine ? 'my opponent' : 'the other side'} want to take?`;
      break;
    case 'left-hanging':
      what = `${m.san} leaves the ${a(c.piece)} on ${c.squares[0]} without enough protection.`;
      why = `${cap(opp)} can take it with ${reply}, winning ${pawns(c.material ?? 0)}.`;
      spot = `Check what the moving piece was protecting before moving it.`;
      break;
    case 'allowed-tactic':
      what = `${m.san} allows ${reply}, a ${motif?.name ?? 'tactic'}. It ${motif?.does ?? 'wins material'}.`;
      why = `The line wins ${pawns(c.material ?? 0)}.`;
      break;
    case 'missed-win':
      what = `${best} was available. It ${motif?.does ?? 'wins material'}${c.motif === 'hanging' && c.piece ? ` (the ${a(c.piece)} on ${c.squares[0]})` : ''}.`;
      why = `Playing ${m.san} instead leaves ${pawns(c.material ?? 0)} on the board.`;
      break;
    case 'unclear': {
      const purpose =
        best && m.altLines[0]
          ? purposeOf({
              fen,
              fenAfter: game.moves[m.ply - 1]!.fenAfter,
              bestLine: m.altLines[0].uci,
              replyLine: m.replyUci,
            })
          : null;
      if (purpose) {
        const d = describePurpose(purpose, best!, { your, opponent: opp });
        what = d.what;
        spot = mine ? d.spot : undefined;
        uncertain = !purpose.material;
      } else {
        uncertain = true;
        const idea = ideaOf(fen, m.altLines[0]?.uci ?? [], game.moves[m.ply - 2]?.uci.slice(2, 4));
        what = idea
          ? `${best} ${idea}.`
          : `The engine prefers ${best ?? 'another move'} here, and the difference is real.`;
        why = idea
          ? shift(m, Your)
          : `${shift(m, Your)} The reason is not a simple tactic, so rather than guess, here is the line it relies on.`;
        spot = undefined;
      }
    }
  }
  const skill = skillOfMistake(m).skill;
  const instead = best
    ? level === 'beginner'
      ? `${best} was better.`
      : `${best} was the move${m.bestLine.length > 1 ? `, for example ${numberLine(fen, m.bestLine.slice(0, level === 'advanced' ? 8 : 4))}` : ''}.`
    : undefined;
  // Missed wins and quiet moves already say what the better move does.
  const idea =
    best && !['missed-win', 'missed-mate', 'unclear'].includes(c.kind)
      ? ideaOf(fen, m.altLines[0]?.uci ?? [], game.moves[m.ply - 2]?.uci.slice(2, 4))
      : null;
  return {
    headline: `${m.san} is ${m.classification === 'inaccuracy' ? 'an inaccuracy' : m.classification === 'miss' ? 'a missed chance' : `a ${info.label.toLowerCase()}`}${numbers}`,
    what,
    why,
    instead,
    better: idea ? `${best} ${idea}.` : undefined,
    spot,
    practise: mine ? { skill, text: `Practise ${SKILLS[skill].plain}.` } : undefined,
    line: c.line.length
      ? {
          label: ['missed-win', 'missed-mate'].includes(c.kind)
            ? 'What you could have had'
            : 'How it goes wrong',
          text: numberLine(
            ['missed-win', 'missed-mate'].includes(c.kind) ? fen : game.moves[m.ply - 1]!.fenAfter,
            c.line.slice(0, level === 'beginner' ? 3 : 7),
          ),
        }
      : undefined,
    uncertain,
  };
}

export const COACHES: Record<CoachStyle, { name: string; note: string }> = {
  friendly: { name: 'Friendly mentor', note: 'Warm and encouraging' },
  analyst: { name: 'Professional analyst', note: 'Neutral and precise' },
  professor: { name: 'Professor', note: 'Explains the principle behind it' },
  advanced: { name: 'Advanced coach', note: 'Direct, assumes you know the terms' },
  minimal: { name: 'Minimalist', note: 'As few words as possible' },
  roast: { name: 'Roast coach', note: 'Teases the move, never the player' },
};

const pickBy = <T>(items: T[], seed: number) => items[Math.abs(seed) % items.length]!;

/** One optional remark in the coach's voice. It never adds chess claims. */
export function remark(style: CoachStyle, m: MoveAnalysis): string {
  const bad = ['mistake', 'blunder', 'miss'].includes(m.classification);
  const good = ['brilliant', 'great'].includes(m.classification);
  if (!bad && !good) return '';
  const lines: Record<CoachStyle, [string[], string[]]> = {
    friendly: [
      [
        'This one is worth a minute. It comes up a lot.',
        'Everyone misses these. Let’s make it the last time.',
        'Good news: this is very trainable.',
      ],
      ['Lovely. Remember how you found that.', 'That was the hard move, and you played it.'],
    ],
    analyst: [[''], ['']],
    professor: [
      [
        'Consider the principle, not only the move.',
        'The position asked a question here. Let us read it again.',
      ],
      ['A textbook decision.', 'Observe how little else worked.'],
    ],
    advanced: [
      ['Candidate moves first, then calculate.', 'Check the forcing replies before committing.'],
      ['Precise.', 'Only move, and you found it.'],
    ],
    minimal: [[''], ['']],
    roast: [
      [
        'That move had a plan. The plan was your opponent’s.',
        'Somewhere, a fork is laughing.',
        'Bold. Wrong, but bold.',
        'The piece did not see it coming either.',
      ],
      ['Who are you and what have you done with the last move?', 'Fine. That was disgustingly good.'],
    ],
  };
  return pickBy(lines[style][bad ? 0 : 1], m.ply * 7 + m.uci.charCodeAt(0));
}

export interface GameSummary {
  headline: string;
  strength: string;
  improve: string;
  next: { skill: SkillId; text: string } | null;
  clock?: string;
}

export function summariseGame(game: Game, an: GameAnalysis): GameSummary {
  const me = game.playerColor ?? 'w';
  const mine = an.moves.filter((m) => m.color === me);
  const res = resultFor(game);
  const acc = an.accuracy[me];
  const moves = Math.ceil(game.moves.length / 2);
  const headline = game.playerColor
    ? `${res === 'win' ? 'You beat' : res === 'loss' ? 'You lost to' : 'You drew with'} ${opponentOf(game)} in ${moves} moves`
    : `${game.white} against ${game.black}, ${moves} moves`;

  const special = mine.filter((m) => m.classification === 'brilliant' || m.classification === 'great');
  const phases = Object.entries(an.phaseAccuracy[me]).sort((x, y) => y[1] - x[1]);
  const serious = mine.filter((m) => ['blunder', 'mistake', 'miss'].includes(m.classification));
  const held = mine.filter((m) => m.expectedBefore < 0.35 && m.loss < 0.03).length;
  let strength: string;
  if (special[0])
    strength = `${special[0].san} on move ${Math.ceil(special[0].ply / 2)} was the only move that worked, and you found it.`;
  else if (!serious.length && mine.length >= 10)
    strength = 'You got through the whole game without a serious mistake.';
  else if (held >= 8) strength = `You kept finding solid moves in a worse position, ${held} of them.`;
  else if (phases[0])
    strength = `Your ${phases[0][0]} was your best phase, at ${Math.round(phases[0][1])}% accuracy.`;
  else
    strength =
      acc === null
        ? 'The game was too short to judge your play fairly.'
        : `Overall accuracy was ${Math.round(acc)}%.`;

  const by = new Map<SkillId, { cost: number; n: number }>();
  for (const m of serious) {
    const { skill } = skillOfMistake(m);
    const e = by.get(skill) ?? { cost: 0, n: 0 };
    by.set(skill, { cost: e.cost + m.loss, n: e.n + 1 });
  }
  const top = [...by.entries()].sort((x, y) => y[1].cost - x[1].cost)[0];
  const improve = top
    ? `${SKILLS[top[0]].name} cost you the most: ${top[1].n === 1 ? 'one moment' : `${top[1].n} moments`} accounted for ${Math.round((100 * top[1].cost) / serious.reduce((s, m) => s + m.loss, 0))}% of what you gave away on serious mistakes.`
    : 'Nothing serious went wrong. A deeper analysis may find finer points.';

  const clocks = game.moves.filter((g, i) => an.moves[i]?.color === me && g.clockMs !== undefined);
  let clock: string | undefined;
  if (game.timeControl.baseMs && clocks.length >= 15) {
    const left = clocks.at(-1)!.clockMs! / game.timeControl.baseMs;
    if (res === 'loss' && left > 0.6)
      clock = `You finished with ${Math.round(left * 100)}% of your clock unused. Spending more of it on critical moves is free strength.`;
    else if (left < 0.05) clock = 'You played the end of this game almost out of time.';
  }
  return {
    headline,
    strength,
    improve,
    next: top ? { skill: top[0], text: `Practise ${SKILLS[top[0]].plain}` } : null,
    clock,
  };
}

/** Plain text for speech: SAN symbols are expanded so voices read them properly. */
export function speakable(text: string): string {
  const names: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };
  return text
    .replace(/\bO-O-O\b/g, 'castles queenside')
    .replace(/\bO-O\b/g, 'castles kingside')
    .replace(
      /\b([KQRBN])([a-h]?[1-8]?)(x?)([a-h][1-8])(\+|#)?/g,
      (_, p: string, d: string, x: string, sq: string, s?: string) =>
        `${names[p]} ${d ? d + ' ' : ''}${x ? 'takes ' : 'to '}${sq}${s === '+' ? ' check' : s === '#' ? ' checkmate' : ''}`,
    )
    .replace(/\b([a-h])x([a-h][1-8])/g, '$1 takes $2')
    .replace(/[★✓≡□]/g, '');
}
