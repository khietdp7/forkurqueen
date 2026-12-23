/** Practice positions. `basis: 'known'` marks results from established endgame theory; `'engine'` marks engine estimates. */
export interface Practice {
  id: string;
  title: string;
  fen: string;
  goal: 'win' | 'draw';
  basis: 'known' | 'engine';
  group: string;
  idea: string;
  method: string[];
}

export const ENDGAMES: Practice[] = [
  {
    id: 'kq-k',
    group: 'Basic mates',
    title: 'King and queen against king',
    fen: '8/8/8/4k3/8/8/8/3QK3 w - - 0 1',
    goal: 'win',
    basis: 'known',
    idea: 'Use the queen to shrink the box, then bring your king.',
    method: [
      'Place the queen a knight’s move from the enemy king. It has to step back.',
      'Copy the king’s steps until it is on the edge.',
      'Leave it at least one legal move, walk your king over, and mate.',
    ],
  },
  {
    id: 'krr-k',
    group: 'Basic mates',
    title: 'Two rooks',
    fen: '8/8/8/4k3/8/8/8/RR2K3 w - - 0 1',
    goal: 'win',
    basis: 'known',
    idea: 'One rook guards a rank, the other gives check on the next.',
    method: [
      'Cut the king off with one rook.',
      'Check with the other on the rank beside it.',
      'If the king attacks a rook, slide it to the far side of the board.',
    ],
  },
  {
    id: 'kr-k',
    group: 'Basic mates',
    title: 'King and rook against king',
    fen: '8/8/8/4k3/8/8/8/R3K3 w - - 0 1',
    goal: 'win',
    basis: 'known',
    idea: 'The rook builds a wall. Your king pushes the other one back.',
    method: [
      'Cut the king off along a rank or file.',
      'Walk your king until the two kings face each other with one square between.',
      'Then check: the king has to give up a rank. Repeat to the edge.',
      'If it is not their move at the right moment, wait with the rook.',
    ],
  },
  {
    id: 'stalemate',
    group: 'Basic mates',
    title: 'Win without stalemate',
    fen: 'k7/2Q5/8/1K6/8/8/8/8 w - - 0 1',
    goal: 'win',
    basis: 'known',
    idea: 'The black king has no moves. If it is not in check on their turn, the game is drawn.',
    method: [
      'Before each move ask: what can they play next?',
      'If the answer is nothing, it must be checkmate.',
    ],
  },
  {
    id: 'q-pawn7',
    group: 'Basic mates',
    title: 'Queen against a pawn about to promote',
    fen: '8/8/8/1K6/8/8/3pk3/7Q w - - 0 1',
    goal: 'win',
    basis: 'known',
    idea: 'Checks force the king in front of its own pawn. Each time, your king gains a step.',
    method: [
      'Approach with checks and pins.',
      'Force the king onto the promotion square.',
      'Use that free move to bring your king closer, and repeat.',
    ],
  },

  {
    id: 'opposition-win',
    group: 'King and pawn',
    title: 'King in front of the pawn',
    fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1',
    goal: 'win',
    basis: 'known',
    idea: 'With your king on the sixth rank ahead of the pawn, you win whoever moves.',
    method: [
      'Step diagonally forward, to d6 or f6.',
      'When they step back opposite you, push the pawn.',
      'Shoulder the king away from the promotion square.',
    ],
  },
  {
    id: 'opposition-draw',
    group: 'King and pawn',
    title: 'Hold with the opposition',
    fen: '8/8/4k3/8/4P3/4K3/8/8 b - - 0 1',
    goal: 'draw',
    basis: 'known',
    idea: 'Stay in front of the pawn. When their king comes up, stand directly opposite it.',
    method: [
      'Block the pawn as long as you can.',
      'When you must retreat, go straight back.',
      'When their king steps forward diagonally, face it with one square between.',
    ],
  },
  {
    id: 'rook-pawn',
    group: 'King and pawn',
    title: 'The corner saves you',
    fen: '1k6/8/K7/P7/8/8/8/8 b - - 0 1',
    goal: 'draw',
    basis: 'known',
    idea: 'Against a rook’s pawn, reaching the corner is enough.',
    method: ['Go to a8 and shuffle.', 'They can only push you into stalemate.'],
  },
  {
    id: 'square',
    group: 'King and pawn',
    title: 'Outside the square',
    fen: '8/8/8/7k/P7/8/8/K7 w - - 0 1',
    goal: 'win',
    basis: 'known',
    idea: 'Draw a square from the pawn to the last rank. If the king cannot step into it, the pawn runs.',
    method: [
      'The square of a pawn on a4 is a4, e4, e8, a8.',
      'The black king is outside it, even after moving. Run.',
    ],
  },
  {
    id: 'breakthrough',
    group: 'King and pawn',
    title: 'Pawn breakthrough',
    fen: '7k/ppp5/8/PPP5/8/8/8/7K w - - 0 1',
    goal: 'win',
    basis: 'known',
    idea: 'Three against three, and the kings are far away. Give up two pawns so the third gets through.',
    method: ['Start with the middle pawn.', 'Whichever way they take, push on the other side.'],
  },
  {
    id: 'outside-passer',
    group: 'King and pawn',
    title: 'Use the outside passed pawn',
    fen: '8/8/4k1p1/7p/P3K2P/6P1/8/8 w - - 0 1',
    goal: 'win',
    basis: 'engine',
    idea: 'The a-pawn is a decoy. Their king has to deal with it while yours eats the other side.',
    method: [
      'Push the a-pawn to drag the king away.',
      'Let it go at the right moment and take on g6 and h5.',
    ],
  },

  {
    id: 'lucena',
    group: 'Rook endings',
    title: 'Lucena: build a bridge',
    fen: '1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1',
    goal: 'win',
    basis: 'known',
    idea: 'Your king hides in front of the pawn. The rook shields it from checks on the way out.',
    method: [
      'Check on d1 to push the king one file away.',
      'Put the rook on the fourth rank.',
      'Walk the king out. When the checks come, block with the rook.',
    ],
  },
  {
    id: 'philidor',
    group: 'Rook endings',
    title: 'Philidor: hold the sixth rank',
    fen: '4k3/R7/1r6/3KP3/8/8/8/8 b - - 0 1',
    goal: 'draw',
    basis: 'known',
    idea: 'Your rook on the sixth rank stops their king from advancing.',
    method: [
      'Wait along the sixth rank.',
      'Once the pawn steps to the sixth, its king has no cover.',
      'Then run your rook to the far end and check from behind.',
    ],
  },
  {
    id: 'rook-extra-pawn',
    group: 'Rook endings',
    title: 'Convert an extra passed pawn',
    fen: '5k2/5ppp/1P6/8/8/8/r4PPP/1R4K1 w - - 0 1',
    goal: 'win',
    basis: 'engine',
    idea: 'Your rook stands behind the passed pawn, where it belongs.',
    method: [
      'Push the pawn while the rook supports it.',
      'Bring the king across once the pawn ties their pieces down.',
      'Watch the back rank before you move the rook.',
    ],
  },
];

/** Middlegame situations reached by ordinary opening moves, so every position is legal by construction. */
export interface Arena {
  id: string;
  title: string;
  moves: string;
  color: 'w' | 'b';
  goal: 'win' | 'draw';
  idea: string;
}
export const ARENAS: Arena[] = [
  {
    id: 'extra-piece',
    title: 'You are a piece up. Finish it.',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxd4 exd4 O-O d6 d3 Nf6 Bg5 Be7',
    color: 'w',
    goal: 'win',
    idea: 'Trade pieces, not pawns, and keep everything protected.',
  },
  {
    id: 'iqp',
    title: 'Play with an isolated queen’s pawn',
    moves: 'e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 e6 Nf3 Be7 cxd5 Nxd5 Bd3 O-O O-O Nc6',
    color: 'w',
    goal: 'win',
    idea: 'The pawn on d4 is weak in an endgame but gives you space now. Keep pieces on and aim at the king.',
  },
  {
    id: 'against-iqp',
    title: 'Play against the isolated pawn',
    moves: 'e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 e6 Nf3 Be7 cxd5 Nxd5 Bd3 O-O O-O Nc6',
    color: 'b',
    goal: 'draw',
    idea: 'Block the pawn on d5, trade minor pieces, then attack it.',
  },
  {
    id: 'king-hunt',
    title: 'King hunt',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+ Ke6 Nc3',
    color: 'w',
    goal: 'win',
    idea: 'You gave a knight to drag the king out. Bring every piece before it escapes. You move after Black’s reply.',
  },
  {
    id: 'survive',
    title: 'Survive the attack',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+ Ke6 Nc3',
    color: 'b',
    goal: 'draw',
    idea: 'You are a piece up with your king in the centre. Keep d5 protected and return material if you must.',
  },
  {
    id: 'opposite-castling',
    title: 'Opposite-side castling',
    moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6 Bc4 Bd7 O-O-O',
    color: 'b',
    goal: 'win',
    idea: 'Both sides attack. The faster one wins, so make every move count on the queenside.',
  },
];
