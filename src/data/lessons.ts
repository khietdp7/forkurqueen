import { Chess } from 'chess.js';
import type { SkillId } from '@/types';

/** Also greets new players on the welcome screen. */
export const FORK_FEN = 'r3k2r/ppp2ppp/6q1/3Nn3/4P3/8/PPP2PPP/R2QR1K1 w kq - 0 1';

export interface LessonStep {
  say: string;
  /** Position by moves from the start, or by FEN. */
  moves?: string;
  fen?: string;
  marks?: Record<string, 'good' | 'bad' | 'info'>;
  arrows?: [from: string, to: string, tone: 'good' | 'bad' | 'info'][];
  ask?: {
    prompt: string;
    /** Accepted moves (SAN). */
    answers: string[];
    hint: string;
    right: string;
  };
}
export interface Lesson {
  id: string;
  title: string;
  level: 'First steps' | 'Building up' | 'Sharper';
  skill: SkillId;
  about: string;
  steps: LessonStep[];
  remember: string;
}

/** Original lessons. tests/integration/content.test.ts checks every answer with the engine. */
export const LESSONS: Lesson[] = [
  {
    id: 'loose-pieces',
    title: 'Loose pieces fall off',
    level: 'First steps',
    skill: 'material',
    about: 'Count attackers and defenders before you move.',
    steps: [
      {
        say: 'Most games below club level are decided by pieces left where they can be taken for nothing. Black has just taken a pawn on e4. Count who guards that knight.',
        moves: 'e4 e5 Nf3 Nf6 Nc3 Nxe4',
        marks: { e4: 'info' },
        ask: {
          prompt: 'Nobody guards it. Take advantage.',
          answers: ['Nxe4'],
          hint: 'One of your knights already looks at e4.',
          right: 'A whole knight for a pawn. It happened because one move was made without counting.',
        },
      },
      {
        say: 'Now you are Black. White’s bishop and knight both look at f7. You have one defender, the king, and it cannot take a guarded piece.',
        moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5',
        arrows: [
          ['c4', 'f7', 'bad'],
          ['g5', 'f7', 'bad'],
        ],
        ask: {
          prompt: 'Two attackers, one defender. Get in the way of one of them.',
          answers: ['d5'],
          hint: 'A pawn can shut the bishop’s diagonal and hit it at the same time.',
          right:
            'Blocking works when you cannot add a defender. The bishop has to react, and f7 can breathe.',
        },
      },
    ],
    remember:
      'A square is safe if it has at least as many defenders as attackers, and the cheaper pieces go first.',
  },
  {
    id: 'scan',
    title: 'Checks, captures, threats',
    level: 'First steps',
    skill: 'threats',
    about: 'The ten-second scan that prevents most disasters.',
    steps: [
      {
        say: 'After every opponent move ask three things: can they give check, can they capture, what do they threaten next? White’s queen has just come out to h5.',
        moves: 'e4 e5 Bc4 Nc6 Qh5',
        arrows: [
          ['h5', 'f7', 'bad'],
          ['c4', 'f7', 'bad'],
        ],
        ask: {
          prompt: 'White threatens mate on f7. Stop it.',
          answers: ['g6', 'Qe7', 'Qf6'],
          hint: 'Chase the queen with a pawn, or add a guard to f7.',
          right: 'Threat seen, threat stopped. White’s early queen move has only helped you.',
        },
      },
      {
        say: 'Black attacks your queen and forgets the scan. Do yours: checks first.',
        moves: 'e4 e5 Bc4 Nc6 Qh5 Nf6',
        ask: {
          prompt: 'Your queen is attacked. Is there something better than running?',
          answers: ['Qxf7#'],
          hint: 'Look at the square both your pieces aim at.',
          right: 'Checkmate. Black’s move looked active and ignored the question that mattered.',
        },
      },
    ],
    remember: 'Before your own idea, always their idea.',
  },
  {
    id: 'fork',
    title: 'The fork',
    level: 'First steps',
    skill: 'tactics',
    about: 'One piece, two targets, not enough time.',
    steps: [
      {
        say: 'A fork attacks two things with one move. Knights are the best at it, because nothing they attack can attack them back unless it is a knight.',
        fen: FORK_FEN,
        marks: { e8: 'info', a8: 'info' },
        ask: {
          prompt: 'Find the square that touches both marked pieces.',
          answers: ['Nxc7+'],
          hint: 'The king’s side of the board is a distraction. Look at c7.',
          right: 'Check comes first, so Black must deal with the king, and the rook falls.',
        },
      },
      {
        say: 'Pawns fork too, and nobody likes trading a piece for a pawn. White has just recaptured on e4.',
        moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Nc3 Nxe4 Nxe4',
        ask: {
          prompt: 'You are Black and a knight down for the moment. Win it back.',
          answers: ['d5'],
          hint: 'Which pawn move hits the bishop and the knight together?',
          right: 'Bishop and knight both hang. This trick was worth planning a move ahead.',
        },
      },
    ],
    remember:
      'Look for two undefended or valuable pieces a jump apart. Then look for the square between them.',
  },
  {
    id: 'pin-skewer',
    title: 'Pins and skewers',
    level: 'Building up',
    skill: 'tactics',
    about: 'Lines that freeze pieces, and lines that go straight through.',
    steps: [
      {
        say: 'The rook looks through the knight at the king. The knight is pinned: it may not leave the file at all. It is protected, so taking it only trades.',
        fen: '4k3/ppp3pp/5p2/4n3/8/8/PPP2PPP/4R1K1 w - - 0 1',
        arrows: [['e1', 'e8', 'good']],
        ask: {
          prompt: 'Do not take the pinned piece. Attack it again, with something cheap.',
          answers: ['f4'],
          hint: 'A pawn can reach f4.',
          right: 'It cannot run and the pawn takes next. Pin, then pile up.',
        },
      },
      {
        say: 'A skewer is the reverse: the more valuable piece stands in front and has to step aside.',
        fen: 'r7/8/8/k7/8/8/1K6/7R w - - 0 1',
        ask: {
          prompt: 'King and rook share a file. Use it.',
          answers: ['Ra1+'],
          hint: 'Give check from the far end of the file.',
          right: 'The king moves, the rook behind it is yours.',
        },
      },
    ],
    remember: 'When two enemy pieces share a line, one of your long-range pieces wants to be on it.',
  },
  {
    id: 'discovery',
    title: 'Discovered attacks and missing guards',
    level: 'Building up',
    skill: 'tactics',
    about: 'Move one piece to fire another, or take away what holds things together.',
    steps: [
      {
        say: 'White’s knight and queen stand on the same file as the black king. When the knight moves, it is check, so the knight is free to go anywhere.',
        moves: 'e4 e5 Nf3 Nf6 Nxe5 Nxe4 Qe2 Nf6',
        arrows: [['e2', 'e8', 'good']],
        ask: {
          prompt: 'Black has to answer the check. Where does the knight do the most damage?',
          answers: ['Nc6+'],
          hint: 'What is the most valuable piece a knight can hit from here?',
          right: 'The check must be answered, and the queen on d8 is lost.',
        },
      },
      {
        say: 'Your queen and bishop aim at h7, but the knight on f6 guards it. One defender, doing one job.',
        fen: 'r4rk1/pp1q1ppp/2pb1n2/3p2B1/3P3Q/3B1N2/PPP2PPP/R4RK1 w - - 0 1',
        marks: { f6: 'info', h7: 'info' },
        ask: {
          prompt: 'Remove the guard.',
          answers: ['Bxf6'],
          hint: 'Take the knight, and see what recapturing would allow.',
          right: 'If the pawn retakes, Qxh7 is mate. Black has to give up the piece.',
        },
      },
    ],
    remember: 'Ask what each defender is guarding. A piece with two jobs, or one vital job, is a target.',
  },
  {
    id: 'back-rank',
    title: 'Back-rank trouble',
    level: 'Building up',
    skill: 'king-safety',
    about: 'Your own pawns can be a prison.',
    steps: [
      {
        say: 'Black’s king has no way out: its own pawns take every escape square.',
        fen: '6k1/5ppp/8/8/8/8/r4PPP/1R4K1 w - - 0 1',
        marks: { f7: 'info', g7: 'info', h7: 'info' },
        ask: {
          prompt: 'Deliver the point.',
          answers: ['Rb8#'],
          hint: 'Any safe check along the last rank ends it.',
          right: 'Mate. Had one of those pawns moved a step earlier, Black would be fine.',
        },
      },
      {
        say: 'This time the last rank is guarded twice. Count again: you also attack twice, and three times with the queen.',
        fen: '3rr1k1/5ppp/8/8/8/3Q4/5PPP/3RR1K1 w - - 0 1',
        ask: {
          prompt: 'Break through, even at a price.',
          answers: ['Qxd8', 'Rxe8+'],
          hint: 'The queen may be given up if a rook delivers mate.',
          right: 'Material does not matter if the last recapture is mate.',
        },
      },
    ],
    remember: 'When the heavy pieces come off the second rank, make a small window for your king.',
  },
  {
    id: 'opening-habits',
    title: 'Good opening habits',
    level: 'First steps',
    skill: 'opening',
    about: 'Three jobs that beat memorising moves.',
    steps: [
      {
        say: 'Three jobs: take space in the centre, bring out knights and bishops, get the king safe. White attacks your e-pawn.',
        moves: 'e4 e5 Nf3',
        arrows: [['f3', 'e5', 'bad']],
        ask: {
          prompt: 'Protect the pawn or hit back, and develop if you can.',
          answers: ['Nc6', 'Nf6', 'd6'],
          hint: 'A knight move does two jobs at once.',
          right: 'Developing with a purpose is worth more than a pawn move that only defends.',
        },
      },
      {
        say: 'Pieces are coming out on both sides. The middle can open at any moment.',
        moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5',
        ask: {
          prompt: 'Continue with one of the three jobs. Do not go hunting yet.',
          answers: ['O-O', 'c3', 'd3', 'Nc3'],
          hint: 'Is your king where it wants to be?',
          right: 'Solid. Once the king is safe, the rooks can join.',
        },
      },
      {
        say: 'Free pawns in the opening deserve suspicion. The knight on f6 looks pinned to the queen, so d5 seems to hang.',
        moves: 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 Nbd7',
        arrows: [
          ['g5', 'd8', 'info'],
          ['c3', 'd5', 'info'],
        ],
        ask: {
          prompt:
            'Taking on d5 loses a piece: the knight recaptures, you take the queen, and Bb4+ wins yours back with interest. Play something sensible.',
          answers: ['e3', 'Nf3'],
          hint: 'Open the way for your king’s bishop, or develop the other knight.',
          right: 'Calm development. The trap only works on people in a hurry.',
        },
      },
    ],
    remember: 'Centre, pieces, king. If you do not know the theory, do the next one of those three.',
  },
  {
    id: 'convert',
    title: 'When you are ahead, simplify',
    level: 'Building up',
    skill: 'conversion',
    about: 'Turn an extra piece into a full point.',
    steps: [
      {
        say: 'You have an extra knight. With fewer pieces on the board there is less left to go wrong, and the extra one counts for more.',
        fen: '3r2k1/pp3pp1/7p/8/8/2N5/PP3PPP/3R2K1 w - - 0 1',
        ask: {
          prompt: 'Choose the simplest road.',
          answers: ['Rxd8+'],
          hint: 'Trade what can be traded.',
          right: 'No rook, no counterplay. The knight will collect pawns.',
        },
      },
      {
        say: 'Keep pawns, though: you need one to become a queen. Here yours is already past every defender.',
        fen: '8/5ppk/8/1P6/8/8/5PPK/8 w - - 0 1',
        ask: {
          prompt: 'Do not drift. What is the winning plan?',
          answers: ['b6'],
          hint: 'Can the black king get there in time?',
          right: 'Three more steps and Black’s king is nowhere near. Count the race, then run it.',
        },
      },
    ],
    remember: 'Ahead in pieces: trade pieces. Ahead in pawns: trade pieces too, and keep the pawns.',
  },
  {
    id: 'defend',
    title: 'Making it hard for them',
    level: 'Sharper',
    skill: 'defense',
    about: 'Lost positions are drawn every day by people who keep asking questions.',
    steps: [
      {
        say: 'You are a rook down and about to be mated on g2. Your queen is alone, but the black king has little cover.',
        fen: '6k1/6p1/8/7Q/8/8/1rq3PP/7K w - - 0 1',
        ask: {
          prompt: 'You cannot win. Can you make sure you do not lose?',
          answers: ['Qe8+'],
          hint: 'What if you never stop giving check?',
          right: 'The checks go on for ever: Qe8+ Kh7, Qh5+ Kg8. Perpetual check, half a point saved.',
        },
      },
      {
        say: 'The other way out is stalemate. If you have no legal move and are not in check, the game is drawn, whatever they own. You are Black, one step from safety.',
        fen: '1k6/8/K7/P7/8/8/8/8 b - - 0 1',
        ask: {
          prompt: 'Reach the corner that cannot be taken from you.',
          answers: ['Ka8'],
          hint: 'Stand in front of the pawn.',
          right:
            'From a8 you can only be shuffled back and forth, or stalemated. A pawn on the edge is not enough to win.',
        },
      },
    ],
    remember: 'When worse: find their threat, stop it, and leave them a decision to make.',
  },
  {
    id: 'quiet-plans',
    title: 'What to do when nothing is happening',
    level: 'Sharper',
    skill: 'calculation',
    about: 'Improve your worst piece.',
    steps: [
      {
        say: 'No checks, no captures, no threats. Ask which of your pieces does the least. Here the rooks sit behind their own pawns while a whole file is empty.',
        fen: 'r4rk1/pp3ppp/2p5/8/8/2P5/PP3PPP/R4RK1 w - - 0 1',
        ask: {
          prompt: 'Put a rook to work.',
          answers: ['Rfe1', 'Rfd1', 'Rad1', 'Rae1'],
          hint: 'Rooks belong on files without pawns.',
          right: 'From an open file the rook can enter the seventh rank, where the pawns live.',
        },
      },
      {
        say: 'Black’s king is active, yours is not. In an endgame the king is a fighting piece worth about four pawns.',
        fen: '8/pp3ppp/4k3/8/8/8/PP3PPP/6K1 w - - 0 1',
        ask: {
          prompt: 'Which piece should improve?',
          answers: ['Kf1'],
          hint: 'There is only one that is not a pawn.',
          right:
            'Towards the centre, straight away. Every step counts when both kings are racing for the same squares.',
        },
      },
    ],
    remember: 'No tactics? Find your laziest piece and give it a job.',
  },
];

export function stepFen(s: LessonStep): string {
  if (s.fen) return s.fen;
  const c = new Chess();
  s.moves?.split(' ').forEach((m) => c.move(m));
  return c.fen();
}
