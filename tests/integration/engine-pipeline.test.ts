/** Runs the shipped Stockfish WASM build, not a mock. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { analyzeGame } from '@/core/analysis/pipeline';
import { explainMove, summariseGame } from '@/core/coaching/coach';
import { loadOpenings, type OpeningBook } from '@/core/chess/openings';
import { Engine } from '@/core/engine/engine';
import { fromFen } from '@/core/engine/position';
import { chooseMove } from '@/core/opponents/choose';
import { exercisesFromGame } from '@/core/training/exercises';
import { extractOpportunities } from '@/core/player-model/evidence';
import { gameEnd } from '@/core/chess/game';
import { nodeTransport } from '../../scripts/node-engine';
import { gameFrom, opponent } from '../fixtures/helpers';

let engine: Engine;
let book: OpeningBook;
beforeAll(async () => {
  engine = new Engine(nodeTransport);
  book = await loadOpenings();
  await engine.init();
});
afterAll(() => engine.dispose());

describe('real engine', () => {
  it('lets an ordinary opponent finish a won queen ending', async () => {
    const chess = new Chess('8/8/8/3k4/8/8/8/KQ6 w - - 0 1');
    const me = opponent({ elo: 1100, seed: 3 });
    for (let i = 0; i < 90 && !chess.isGameOver(); i++) {
      if (chess.turn() === 'w') {
        const m = await chooseMove({
          chess,
          position: fromFen(chess.fen()),
          history: null,
          book: null,
          opponent: me,
          engine,
        });
        chess.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] });
      } else chess.move(chess.moves()[(i * 7) % chess.moves().length]!);
    }
    expect(chess.isCheckmate()).toBe(true);
  }, 60_000);
  it('reports consistent White-perspective scores for both sides to move', async () => {
    const up = 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
    for (const turn of ['w', 'b']) {
      const r = await engine.evaluate(fromFen(`${up} ${turn} KQkq - 0 1`), { nodes: 20_000, multipv: 2 });
      expect(r.lines).toHaveLength(2);
      const s = r.lines[0]!.score;
      expect(s.kind === 'cp' ? s.cp : 9999).toBeGreaterThan(400);
    }
  });
  it('finds mate and says who wins', async () => {
    const r = await engine.evaluate(fromFen('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'), {
      nodes: 10_000,
      multipv: 1,
    });
    expect(r.lines[0]).toEqual({ score: { kind: 'mate', moves: 1, winner: 'w' }, moves: ['a1a8'] });
  });
  it('can be cancelled and stays usable', async () => {
    const ac = new AbortController();
    const p = engine.evaluate(fromFen(new Chess().fen()), {
      nodes: 50_000_000,
      multipv: 1,
      signal: ac.signal,
    });
    setTimeout(() => ac.abort(), 60);
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    const r = await engine.evaluate(fromFen('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'), {
      nodes: 5_000,
      multipv: 1,
    });
    expect(r.lines[0]!.moves[0]).toBe('a1a8');
  });
});

describe('pipeline on a real game', () => {
  it('explains the scholar’s mate from the loser’s side', async () => {
    const g = gameFrom('e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#', { playerColor: 'b', white: 'Rival', black: 'Tester' });
    const an = await analyzeGame(g, engine, book, { preset: 'quick' });
    const bad = an.moves[5]!;
    expect(bad.classification).toBe('blunder');
    expect(bad.cause).toMatchObject({ kind: 'allowed-mate', mateIn: 1 });
    expect(an.keyPlies).toEqual([6]);
    const x = explainMove(bad, g, 'beginner');
    expect(x.what).toContain('checkmate in one move, starting with Qxf7#');
    expect(x.uncertain).toBe(false);
    expect(summariseGame(g, an).headline).toBe('You lost to Rival in 4 moves');
    const ex = exercisesFromGame(g, an);
    ex.forEach((e) => expect(e.accepted).not.toContain('g8f6'));
    expect(extractOpportunities(g, an).some((o) => o.skill === 'king-safety' && !o.success)).toBe(true);
  });
  it('blames a hung queen once, not again on the moves that follow', async () => {
    const g = gameFrom(
      'e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 d3 d6 Bg5 h6 Bh4 g5 Bg3 Qe7 Nc3 Qe6 Bxe6 Bxe6 Nd5 Bxd5 exd5 Ne7',
      { playerColor: 'b', white: 'Rival', black: 'Tester' },
    );
    const an = await analyzeGame(g, engine, book, { preset: 'quick' });
    const q = an.moves.find((m) => m.san === 'Qe6')!;
    expect(q.classification).toBe('blunder');
    expect(q.cause).toMatchObject({ kind: 'moved-into-capture', piece: 'q' });
    expect(an.moves[19]!.classification).not.toMatch(/blunder|mistake/);
    expect(an.moves[0]!.classification).toBe('book');
    expect(an.turningPoint).toBe(q.ply);
  });
});

describe('sparring', () => {
  it('plays a full legal game between two generated opponents', async () => {
    const c = new Chess();
    const sides = {
      w: opponent({ elo: 900, seed: 11 }),
      b: opponent({ elo: 1300, seed: 12, archetype: 'attacker' }),
    };
    while (!gameEnd(c) && c.history().length < 240) {
      const r = await chooseMove({
        chess: c,
        position: fromFen(c.fen()),
        history: c.history(),
        opponent: sides[c.turn()],
        engine,
        book,
      });
      c.move({ from: r.uci.slice(0, 2), to: r.uci.slice(2, 4), promotion: r.uci[4] });
    }
    expect(c.history().length).toBeGreaterThan(20);
  });
});
