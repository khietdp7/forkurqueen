import { Chess } from 'chess.js';
import { gameEnd, START_FEN, toGameMoves } from '@/core/chess/game';
import { InfoCollector } from '@/core/engine/uci';
import type { EnginePosition, EvaluateOptions, Evaluator, UciTransport } from '@/core/engine/engine';
import { positionKey } from '@/core/engine/engine';
import { fingerprint } from '@/services/storage/repo';
import type {
  Color,
  EngineEvaluation,
  Game,
  OpponentProfile,
  PlayerProfile,
  SkillOpportunity,
} from '@/types';

export const profile = (x: Partial<PlayerProfile> = {}): PlayerProfile => ({
  id: 'p1',
  name: 'Tester',
  createdAt: 0,
  aliases: [],
  experience: 'casual',
  goals: [],
  coachStyle: 'friendly',
  explanation: 'intermediate',
  sessionMinutes: 10,
  pace: 'balanced',
  timeControls: [],
  ...x,
});

export const opponent = (x: Partial<OpponentProfile> = {}): OpponentProfile => ({
  name: 'Testa Rook',
  avatarSeed: 1,
  elo: 1200,
  band: 'Even match',
  archetype: 'balanced',
  seed: 42,
  ...x,
});

export function gameFrom(sans: string, x: Partial<Game> = {}): Game {
  const c = new Chess(x.initialFen ?? START_FEN);
  for (const s of sans.split(/\s+/).filter(Boolean)) c.move(s);
  const end = gameEnd(c);
  const moves = toGameMoves(c);
  const g: Game = {
    id: 'g1',
    profileId: 'p1',
    source: 'sparring',
    fingerprint: '',
    white: 'Tester',
    black: 'Rival',
    playerColor: 'w' as Color,
    result: end?.result ?? '*',
    termination: end?.reason ?? '',
    playedAt: 1_700_000_000_000,
    timeClass: 'untimed',
    timeControl: { baseMs: null, incMs: 0 },
    rated: false,
    initialFen: START_FEN,
    moves,
    plyCount: moves.length,
    pgn: c.pgn(),
    ...x,
  };
  g.fingerprint = fingerprint(g);
  return g;
}

export const opp = (x: Partial<SkillOpportunity> & { id: string }): SkillOpportunity => ({
  profileId: 'p1',
  gameId: x.id.split(':')[0]!,
  ply: 1,
  skill: 'tactics',
  success: true,
  cost: 0,
  source: 'chesscom',
  assisted: false,
  rated: true,
  timeClass: 'rapid',
  playedAt: Date.now(),
  version: 1,
  ...x,
});

/** Evaluator that returns scripted info lines per ply count; anything else is dead equal. */
export function scripted(script: Record<string, string[]>): Evaluator & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async evaluate(pos: EnginePosition, opts: EvaluateOptions): Promise<EngineEvaluation> {
      const c = new Chess(pos.fen);
      pos.moves.forEach((m) => c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }));
      const fen = c.fen();
      calls.push(fen);
      const col = new InfoCollector(c.turn());
      const key = Object.keys(script).find((k) => fen.startsWith(k));
      const legal = c.moves({ verbose: true });
      (key
        ? script[key]!
        : [`info depth 10 multipv 1 score cp 0 nodes 1 pv ${legal[0] ? legal[0].from + legal[0].to : ''}`]
      ).forEach((l) => col.add(l));
      return {
        positionKey: positionKey(pos),
        fen,
        lines: col.lines(),
        depth: 10,
        nodes: 1,
        budget: opts,
        engine: 'fake',
      };
    },
  };
}

/** Transport whose replies the test controls. */
export class FakeTransport implements UciTransport {
  sent: string[] = [];
  terminated = false;
  private line: (l: string) => void = () => {};
  private err: (e: Error) => void = () => {};
  constructor(private auto = true) {}
  send(c: string) {
    this.sent.push(c);
    if (!this.auto) return;
    if (c === 'uci') queueMicrotask(() => this.emit('id name Fakefish', 'uciok'));
    if (c === 'isready') queueMicrotask(() => this.emit('readyok'));
  }
  emit(...l: string[]) {
    l.forEach((x) => this.line(x));
  }
  fail(m: string) {
    this.err(new Error(m));
  }
  onLine(cb: (l: string) => void) {
    this.line = cb;
  }
  onError(cb: (e: Error) => void) {
    this.err = cb;
  }
  terminate() {
    this.terminated = true;
  }
}
export const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
