/** Live game state. Rules, clocks and persistence live here; React only renders it. */
import { Chess } from 'chess.js';
import { create } from 'zustand';
import { useApp } from '@/app/store';
import { type GameEnd, gameEnd, lineToSan, playUci, START_FEN, uciOf } from '@/core/chess/game';
import { loadOpenings, type OpeningBook } from '@/core/chess/openings';
import { PIECE_NAME, parseBoard, toIndex } from '@/core/chess/board';
import { isAbort } from '@/core/engine/engine';
import { enginePositionAt } from '@/core/engine/position';
import { expectedScore } from '@/core/engine/score';
import { chooseMove, thinkTimeMs } from '@/core/opponents/choose';
import { findCause } from '@/core/tactics/cause';
import { threatsAgainst } from '@/core/tactics/motifs';
import { MOTIF_INFO } from '@/core/coaching/coach';
import { buildPgn, classOf } from '@/services/importer/pgn';
import { engine, useQueue } from '@/services/runtime';
import { db } from '@/services/storage/db';
import { addGames, fingerprint } from '@/services/storage/repo';
import type {
  AssistanceRecord,
  Color,
  Game,
  GameMove,
  GameSource,
  OpponentProfile,
  TimeControl,
} from '@/types';
import { newId } from '@/utils/rng';
import { cue } from '@/utils/sound';

export type Coaching = 'every' | 'serious' | 'off';

export interface SessionConfig {
  source: GameSource;
  opponent: OpponentProfile;
  color: Color;
  timeControl: TimeControl;
  blind: boolean;
  /** Guided games only: how often to step in after a mistake. */
  coaching?: Coaching;
  scenario?: { id: string; fen: string; title: string; goal: 'win' | 'draw' };
  playerName: string;
  playerElo: number;
  profileId: string;
}

export interface Intervention {
  ply: number;
  text: string;
  squares: string[];
}
export interface Hint {
  level: number;
  text: string;
  squares: string[];
  move?: string;
}

interface Live {
  id: string;
  config: SessionConfig;
  moves: GameMove[];
  startedAt: number;
  clocks: Record<Color, number>;
  assistance: AssistanceRecord;
}

interface SessionState {
  live: Live | null;
  fen: string;
  /** Timestamp when the running clock started, or 0 when stopped. */
  runningSince: number;
  thinking: boolean;
  /** Moves to play as soon as it is the user's turn, oldest first. */
  premoves: string[];
  end: GameEnd | null;
  saved: string | null;
  error: string | null;
  intervention: Intervention | null;
  hint: Hint | null;
  busyHint: boolean;
  start(c: SessionConfig): Promise<void>;
  restore(): Promise<boolean>;
  userMove(uci: string): void;
  premove(uci: string): void;
  cancelPremoves(): void;
  resign(): void;
  offerDraw(): Promise<void>;
  abandon(): Promise<void>;
  takeback(): void;
  dismiss(): void;
  askHint(): Promise<void>;
  retryOpponent(): void;
  checkFlag(): void;
}

let ctl: AbortController | null = null;
let book: OpeningBook | null = null;

const chessOf = (l: Live): Chess => {
  const c = new Chess(l.config.scenario?.fen ?? START_FEN);
  l.moves.forEach((m) => playUci(c, m.uci));
  return c;
};
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const canMate = (c: Chess, side: Color) => {
  const p = c
    .board()
    .flat()
    .filter((x) => x && x.color === side && x.type !== 'k');
  return p.some((x) => 'pqr'.includes(x!.type)) || p.length > 1;
};
const save = (l: Live | null) => db.kv.put({ key: 'activeGame', value: l });

export const remaining = (
  s: Pick<SessionState, 'live' | 'runningSince' | 'fen'>,
  side: Color,
  now = Date.now(),
): number => {
  if (!s.live) return 0;
  const running = s.runningSince && s.fen.split(' ')[1] === side;
  return Math.max(0, s.live.clocks[side] - (running ? now - s.runningSince : 0));
};

export const useSession = create<SessionState>((set, get) => {
  /** Charges the side to move and returns its clock including increment. */
  const settleClock = (l: Live, side: Color): Live['clocks'] => {
    if (l.config.timeControl.baseMs === null) return l.clocks;
    const spent = get().runningSince ? Date.now() - get().runningSince : 0;
    return { ...l.clocks, [side]: Math.max(0, l.clocks[side] - spent) + l.config.timeControl.incMs };
  };

  const finish = async (end: GameEnd) => {
    const l = get().live;
    if (!l || get().end) return;
    ctl?.abort();
    set({ end, runningSince: 0, thinking: false, premoves: [], hint: null, intervention: null });
    cue('end');
    const c = l.config;
    const me = { name: c.playerName, elo: c.playerElo };
    const them = { name: c.opponent.name, elo: c.opponent.elo };
    const [w, b] = c.color === 'w' ? [me, them] : [them, me];
    const opening = c.scenario ? null : (await loadOpenings()).identify(l.moves);
    const base = {
      white: w.name,
      black: b.name,
      whiteElo: w.elo,
      blackElo: b.elo,
      result: end.result,
      playedAt: l.startedAt,
      timeControl: c.timeControl,
      initialFen: c.scenario?.fen ?? START_FEN,
      moves: l.moves,
      termination: end.reason,
    };
    const game: Game = {
      ...base,
      id: l.id,
      profileId: c.profileId,
      source: c.source,
      fingerprint: '',
      playerColor: c.color,
      timeClass: classOf(c.timeControl.baseMs, c.timeControl.incMs),
      rated: false,
      plyCount: l.moves.length,
      opening: opening?.line
        ? { eco: opening.line.eco, name: opening.line.name, ply: opening.ply }
        : undefined,
      pgn: buildPgn(base, c.scenario ? c.scenario.title : 'Sparring'),
      opponent: c.opponent,
      assistance: l.assistance,
      scenarioId: c.scenario?.id,
    };
    // Two sparring games with identical moves are still two games.
    game.fingerprint = `sparring:${l.id}:${fingerprint(game)}`;
    if (l.moves.length >= 2) {
      await addGames([game]);
      if (useApp.getState().settings.autoAnalyze)
        useQueue.getState().add([{ gameId: game.id, preset: 'standard' }], true);
      set({ saved: game.id });
    }
    await save(null);
  };

  const push = (uci: string, by: Color): Live | null => {
    const l = get().live;
    if (!l || get().end) return null;
    const c = chessOf(l);
    if (c.turn() !== by) return null;
    const m = playUci(c, uci);
    if (!m) return null;
    const clocks = settleClock(l, by);
    const timed = l.config.timeControl.baseMs !== null;
    const next: Live = {
      ...l,
      clocks,
      moves: [
        ...l.moves,
        {
          ply: l.moves.length + 1,
          san: m.san,
          uci: uciOf(m),
          fenAfter: c.fen(),
          ...(timed ? { clockMs: clocks[by] } : {}),
        },
      ],
    };
    cue(m.captured ? 'capture' : 'move');
    set({ live: next, fen: c.fen(), runningSince: timed ? Date.now() : 0, hint: null, intervention: null });
    void save(next);
    const end = gameEnd(c);
    if (end) void finish(end);
    return next;
  };

  const opponentTurn = async () => {
    const s = get();
    const l = s.live;
    if (!l || s.end) return;
    const c = chessOf(l);
    const side = other(l.config.color);
    if (c.turn() !== side) return;
    ctl = new AbortController();
    const mine = ctl;
    set({ thinking: true, error: null });
    const t0 = Date.now();
    try {
      book ??= await loadOpenings();
      const r = await chooseMove({
        chess: c,
        position: enginePositionAt(
          { initialFen: l.config.scenario?.fen ?? START_FEN, moves: l.moves },
          l.moves.length,
        ),
        history: l.config.scenario ? null : l.moves.map((m) => m.san),
        opponent: l.config.opponent,
        engine,
        book,
        signal: mine.signal,
      });
      const base = l.config.timeControl.baseMs;
      const wait =
        thinkTimeMs(r.effort, base === null ? null : remaining(get(), side), base, Math.random()) -
        (Date.now() - t0);
      if (wait > 0) await new Promise((res) => setTimeout(res, wait));
      if (mine.signal.aborted || get().live?.id !== l.id) return;
      set({ thinking: false });
      push(r.uci, side);
      playPremove();
    } catch (e) {
      if (isAbort(e)) return;
      set({
        thinking: false,
        premoves: [],
        runningSince: 0,
        error: 'The engine stopped responding. Your game is safe: try again to continue.',
      });
    }
  };

  /** Plays the oldest premove if the opponent's move left it legal. Otherwise the whole plan is dropped. */
  const playPremove = () => {
    const { premoves, end, live } = get();
    const [first, ...rest] = premoves;
    if (!first || end || !live) return;
    const legal = !!playUci(chessOf(live), first);
    set({ premoves: legal ? rest : [] });
    if (legal) get().userMove(first);
  };

  /** Guided games: compare the move just played with the best one and speak up if it mattered. */
  const review = async (l: Live): Promise<boolean> => {
    const mode = l.config.coaching;
    if (l.config.source !== 'guided' || !mode || mode === 'off') return false;
    const g = { initialFen: START_FEN, moves: l.moves };
    const n = l.moves.length;
    const budget = { nodes: 40_000, multipv: 1, priority: 0 };
    try {
      set({ thinking: true });
      const before = await engine.evaluate(enginePositionAt(g, n - 1), budget);
      const after = await engine.evaluate(enginePositionAt(g, n), budget);
      if (get().live?.id !== l.id || get().live?.moves.length !== n || get().end) return true;
      const me = l.config.color;
      const loss = expectedScore(before.lines[0]!.score, me) - expectedScore(after.lines[0]!.score, me);
      const played = l.moves[n - 1]!;
      if (before.lines[0]!.moves[0] === played.uci || loss < (mode === 'every' ? 0.08 : 0.18)) return false;
      const fen = n > 1 ? l.moves[n - 2]!.fenAfter : START_FEN;
      const cause = findCause({
        fen,
        played: played.uci,
        bestLine: before.lines[0]!.moves,
        replyLine: after.lines[0]!.moves,
        scoreBefore: before.lines[0]!.score,
        scoreAfter: after.lines[0]!.score,
      });
      const reply =
        cause.kind === 'moved-into-capture'
          ? cause.line[0]
          : lineToSan(played.fenAfter, after.lines[0]!.moves, 1)[0];
      const text =
        cause.kind === 'missed-win' || cause.kind === 'missed-mate'
          ? `There was something better than ${played.san}: ${cause.motif === 'hanging' ? 'a piece was there for the taking' : cause.kind === 'missed-mate' ? 'a forced mate' : `a ${MOTIF_INFO[cause.motif ?? 'fork'].name}`}. Want another look?`
          : cause.kind === 'unclear'
            ? `${played.san} gives away part of your position. The engine prefers another plan.`
            : `Careful: after ${played.san}, your opponent has ${reply}. Do you see what it does?`;
      set({
        thinking: false,
        premoves: [],
        runningSince: 0,
        intervention: {
          ply: n,
          text,
          squares: cause.kind.startsWith('missed') ? [] : cause.squares.slice(0, 2),
        },
        live: {
          ...get().live!,
          assistance: { ...l.assistance, interventions: l.assistance.interventions + 1 },
        },
      });
      return true;
    } catch {
      set({ thinking: false });
      return false;
    }
  };

  const blank = {
    runningSince: 0,
    thinking: false,
    premoves: [],
    end: null,
    saved: null,
    error: null,
    intervention: null,
    hint: null,
    busyHint: false,
  };

  return {
    live: null,
    fen: START_FEN,
    ...blank,
    async start(config) {
      ctl?.abort();
      const base = config.timeControl.baseMs ?? 0;
      const live: Live = {
        id: newId(),
        config,
        moves: [],
        startedAt: Date.now(),
        clocks: { w: base, b: base },
        assistance: { hints: 0, takebacks: 0, interventions: 0 },
      };
      const fen = config.scenario?.fen ?? START_FEN;
      set({ ...blank, live, fen });
      await save(live);
      void opponentTurn();
    },
    async restore() {
      if (get().live) return true;
      const l = (await db.kv.get('activeGame'))?.value as Live | null | undefined;
      if (!l || l.config.profileId !== useApp.getState().profileId) return false;
      if (get().live) return true;
      const fen = l.moves.at(-1)?.fenAfter ?? l.config.scenario?.fen ?? START_FEN;
      set({
        ...blank,
        live: l,
        fen,
        runningSince: l.config.timeControl.baseMs !== null && l.moves.length ? Date.now() : 0,
      });
      void opponentTurn();
      return true;
    },
    userMove(uci) {
      const l = get().live;
      if (!l || get().intervention) return;
      const next = push(uci, l.config.color);
      if (!next || get().end) return;
      void review(next).then((stop) => {
        if (!stop) void opponentTurn();
      });
    },
    premove(uci) {
      const s = get();
      if (!s.live || s.end || s.error || s.intervention || s.fen.split(' ')[1] === s.live.config.color)
        return;
      set({ premoves: [...s.premoves, uci] });
    },
    cancelPremoves() {
      if (get().premoves.length) set({ premoves: [] });
    },
    resign() {
      const c = get().live?.config.color;
      if (c) void finish({ result: c === 'w' ? '0-1' : '1-0', reason: 'resignation' });
    },
    async offerDraw() {
      const l = get().live;
      if (!l || get().end || get().busyHint) return;
      set({ busyHint: true });
      const e = await engine
        .evaluate(
          enginePositionAt(
            { initialFen: l.config.scenario?.fen ?? START_FEN, moves: l.moves },
            l.moves.length,
          ),
          { nodes: 40_000, multipv: 1, priority: 0 },
        )
        .catch(() => null);
      set({ busyHint: false });
      if (!e || get().live?.id !== l.id || get().end) return;
      const theirs = expectedScore(e.lines[0]!.score, other(l.config.color));
      if (l.moves.length >= 40 && theirs <= 0.53) void finish({ result: '1/2-1/2', reason: 'agreement' });
      else
        useApp
          .getState()
          .notify(
            l.moves.length < 40
              ? `${l.config.opponent.name} wants to play on. It is early.`
              : `${l.config.opponent.name} declines the draw.`,
          );
    },
    async abandon() {
      ctl?.abort();
      set({ live: null, ...blank, fen: START_FEN });
      await save(null);
    },
    takeback() {
      const s = get();
      const l = s.live;
      if (!l || s.end || l.config.source !== 'guided' || !l.moves.length) return;
      ctl?.abort();
      const mine = (n: number) => (n % 2 === 0 ? 'w' : 'b') === l.config.color;
      let n = l.moves.length - 1;
      while (n > 0 && !mine(n)) n--;
      if (!mine(n)) return;
      const live = {
        ...l,
        moves: l.moves.slice(0, n),
        assistance: { ...l.assistance, takebacks: l.assistance.takebacks + 1 },
      };
      set({
        live,
        fen: live.moves.at(-1)?.fenAfter ?? START_FEN,
        thinking: false,
        premoves: [],
        intervention: null,
        hint: null,
        runningSince: l.config.timeControl.baseMs !== null ? Date.now() : 0,
      });
      void save(live);
    },
    dismiss() {
      const l = get().live;
      set({ intervention: null, runningSince: l?.config.timeControl.baseMs !== null ? Date.now() : 0 });
      void opponentTurn();
    },
    async askHint() {
      const s = get();
      const l = s.live;
      if (!l || s.end || s.busyHint || l.config.source !== 'guided' || s.fen.split(' ')[1] !== l.config.color)
        return;
      const level = (s.hint?.level ?? 0) + 1;
      if (level > 3) return;
      set({ busyHint: true });
      try {
        const e = await engine.evaluate(
          enginePositionAt({ initialFen: START_FEN, moves: l.moves }, l.moves.length),
          { nodes: 80_000, multipv: 1, priority: 0 },
        );
        if (get().fen !== s.fen) return;
        const best = e.lines[0]!.moves[0]!;
        const piece = parseBoard(s.fen)[toIndex(best.slice(0, 2))]!;
        const threat = threatsAgainst(s.fen, l.config.color)[0];
        const hints: Hint[] = [
          threat
            ? {
                level: 1,
                text:
                  threat.kind === 'mate'
                    ? 'Your opponent is threatening mate. Deal with that first.'
                    : `Your ${threat.piece} on ${threat.square} is in danger.`,
                squares: [threat.square],
              }
            : {
                level: 1,
                text: 'Nothing of yours is in danger. Look for checks, captures, then your least active piece.',
                squares: [],
              },
          {
            level: 2,
            text: `The ${PIECE_NAME[piece.type]} on ${best.slice(0, 2)} has the best move.`,
            squares: [best.slice(0, 2)],
          },
          {
            level: 3,
            text: `${lineToSan(s.fen, [best])[0]} is the strongest move.`,
            squares: [],
            move: best,
          },
        ];
        const live = {
          ...get().live!,
          assistance: { ...get().live!.assistance, hints: get().live!.assistance.hints + 1 },
        };
        set({ hint: hints[level - 1]!, live });
        void save(live);
      } catch {
        useApp.getState().notify('No hint available right now.');
      } finally {
        set({ busyHint: false });
      }
    },
    retryOpponent() {
      const l = get().live;
      set({
        error: null,
        runningSince: l?.config.timeControl.baseMs !== null && l?.moves.length ? Date.now() : 0,
      });
      void opponentTurn();
    },
    checkFlag() {
      const s = get();
      if (!s.live || s.end || !s.runningSince || s.live.config.timeControl.baseMs === null) return;
      const side = s.fen.split(' ')[1] as Color;
      if (remaining(s, side) > 0) return;
      const c = new Chess(s.fen);
      const winner = other(side);
      void finish(
        canMate(c, winner)
          ? { result: winner === 'w' ? '1-0' : '0-1', reason: 'time' }
          : { result: '1/2-1/2', reason: 'time, with insufficient material' },
      );
    },
  };
});
