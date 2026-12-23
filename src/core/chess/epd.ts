/** Position identity without move counters: board, turn, castling, en passant. */
export const epd = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
