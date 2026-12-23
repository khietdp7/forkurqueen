/** Shared domain model. Everything the pipeline produces or persists is typed here. */

export type Color = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

/** Always from White's perspective. Mate is never folded into centipawns. */
export type Score = { kind: 'cp'; cp: number } | { kind: 'mate'; moves: number; winner: Color };

export interface PrincipalVariation {
  score: Score;
  /** UCI moves. */
  moves: string[];
}

export interface EngineEvaluation {
  /** Position identity, see engine/position.ts. */
  positionKey: string;
  fen: string;
  lines: PrincipalVariation[];
  depth: number;
  nodes: number;
  budget: SearchBudget;
  engine: string;
}

export interface SearchBudget {
  nodes?: number;
  movetimeMs?: number;
  depth?: number;
  multipv: number;
  infinite?: boolean;
}

export type GameSource =
  'chesscom' | 'pgn' | 'sparring' | 'sparring-blind' | 'diagnostic' | 'adaptive' | 'guided' | 'scenario';

export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily' | 'untimed';

export interface AssistanceRecord {
  hints: number;
  takebacks: number;
  interventions: number;
}

export interface GameMove {
  ply: number;
  san: string;
  uci: string;
  fenAfter: string;
  /** Remaining clock after the move, if known. */
  clockMs?: number;
}

export interface TimeControl {
  /** null = untimed. */
  baseMs: number | null;
  incMs: number;
}

export interface Game {
  id: string;
  profileId: string;
  source: GameSource;
  /** Stable identity used for duplicate detection. */
  fingerprint: string;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  /** null when neither player could be matched to the profile. */
  playerColor: Color | null;
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  termination: string;
  playedAt: number;
  timeClass: TimeClass;
  timeControl: TimeControl;
  rated: boolean;
  initialFen: string;
  moves: GameMove[];
  plyCount: number;
  opening?: { eco: string; name: string; ply: number };
  url?: string;
  /** Original record exactly as imported. */
  pgn: string;
  opponent?: OpponentProfile;
  assistance?: AssistanceRecord;
  scenarioId?: string;
  analyzedVersion?: number;
}

export type MoveClass =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'miss'
  | 'forced';

export type Phase = 'opening' | 'middlegame' | 'endgame';

export type Motif =
  | 'hanging'
  | 'fork'
  | 'pin'
  | 'skewer'
  | 'discovered'
  | 'trapped'
  | 'removed-defender'
  | 'back-rank'
  | 'mate'
  | 'bad-trade'
  | 'promotion';

export interface TacticalEvent {
  motif: Motif;
  /** Side that benefits. */
  side: Color;
  /** Move that executes or creates the motif (UCI). */
  move: string;
  /** Actor square first, then targets. */
  squares: string[];
  pieces: string[];
  confidence: 'verified' | 'geometric';
  detection: string;
}

/** Why a move went wrong, or what it missed. `unclear` is an honest answer. */
export type CauseKind =
  | 'allowed-mate'
  | 'missed-mate'
  | 'moved-into-capture'
  | 'ignored-threat'
  | 'left-hanging'
  | 'allowed-tactic'
  | 'missed-win'
  | 'bad-trade'
  | 'unclear';

export interface MoveCause {
  kind: CauseKind;
  motif?: Motif;
  squares: string[];
  piece?: PieceType;
  /** Net material (pawns) that changes hands in the supporting line. */
  material?: number;
  /** Supporting continuation in SAN. */
  line: string[];
  mateIn?: number;
}

export interface MoveAnalysis {
  ply: number;
  color: Color;
  san: string;
  uci: string;
  phase: Phase;
  classification: MoveClass;
  /** Expected score (0..1) for the mover before / after. */
  expectedBefore: number;
  expectedAfter: number;
  loss: number;
  accuracy: number;
  scored: boolean;
  scoreBefore: Score;
  scoreAfter: Score;
  bestUci: string | null;
  bestSan: string | null;
  bestLine: string[];
  altLines: { san: string[]; uci: string[]; score: Score }[];
  /** What the opponent does next if the move is punished (SAN). */
  replyLine: string[];
  replyUci: string[];
  events: TacticalEvent[];
  cause?: MoveCause;
  verified: boolean;
}

export interface GameAnalysis {
  gameId: string;
  profileId: string;
  version: number;
  preset: AnalysisPreset;
  engine: string;
  createdAt: number;
  moves: MoveAnalysis[];
  scores: Score[];
  accuracy: { w: number | null; b: number | null };
  phaseAccuracy: Record<Color, Partial<Record<Phase, number>>>;
  counts: Record<Color, Partial<Record<MoveClass, number>>>;
  /** Plies worth looking at first, most instructive first. */
  keyPlies: number[];
  turningPoint: number | null;
}

export type AnalysisPreset = 'quick' | 'standard' | 'deep';

export type SkillId =
  | 'opening'
  | 'tactics'
  | 'threats'
  | 'calculation'
  | 'material'
  | 'king-safety'
  | 'defense'
  | 'conversion'
  | 'endgame'
  | 'time';

/** One opportunity to show a skill, taken from one move of one game. */
export interface SkillOpportunity {
  id: string;
  profileId: string;
  gameId: string;
  ply: number;
  skill: SkillId;
  motif?: Motif;
  success: boolean;
  /** Expected score lost on this move. */
  cost: number;
  source: GameSource;
  assisted: boolean;
  rated: boolean;
  timeClass: TimeClass;
  playedAt: number;
  version: number;
}

export type ArchetypeId =
  | 'attacker'
  | 'defender'
  | 'strategist'
  | 'counter'
  | 'gambiteer'
  | 'theorist'
  | 'finisher'
  | 'opportunist'
  | 'balanced';

export interface OpponentProfile {
  name: string;
  avatarSeed: number;
  elo: number;
  band: string;
  archetype: ArchetypeId;
  seed: number;
}

export type ExperienceLevel = 'new' | 'casual' | 'club' | 'strong' | 'expert';
export type ExplanationLevel = 'beginner' | 'intermediate' | 'advanced';
export type CoachStyle = 'friendly' | 'analyst' | 'professor' | 'advanced' | 'minimal' | 'roast';

export interface PlayerProfile {
  id: string;
  name: string;
  createdAt: number;
  chesscomUsername?: string;
  /** Extra names used to recognise the player in PGN files. */
  aliases: string[];
  selfRating?: number;
  chesscomRatings?: Partial<Record<TimeClass, number>>;
  chesscomSyncedAt?: number;
  experience: ExperienceLevel;
  goals: SkillId[];
  coachStyle: CoachStyle;
  explanation: ExplanationLevel;
  sessionMinutes: number;
  pace: Pace;
  timeControls: TimeClass[];
  /** Academy lessons finished. */
  lessons?: string[];
}

export type Pace = 'relaxed' | 'balanced' | 'intensive' | 'competitive';

export type ExerciseKind = 'best-move' | 'threat' | 'defense';

export interface Exercise {
  id: string;
  profileId: string;
  kind: ExerciseKind;
  origin: 'mistake' | 'puzzle' | 'import';
  fen: string;
  /** Solver's moves and forced replies alternate; solver moves first. */
  solution: string[];
  /** Other first moves of equal strength. */
  accepted: string[];
  themes: string[];
  skill: SkillId;
  rating: number;
  gameId?: string;
  ply?: number;
  /** Move originally played, for "beat your past self". */
  playedUci?: string;
  createdAt: number;
}

export interface ReviewState {
  /** `${profileId}:${exerciseId}` */
  id: string;
  profileId: string;
  exerciseId: string;
  box: number;
  dueAt: number;
  lastAt: number;
  attempts: number;
  independentSuccesses: number;
  lapses: number;
}

export interface Attempt {
  id: string;
  profileId: string;
  exerciseId: string;
  skill: SkillId;
  themes: string[];
  rating: number;
  correct: boolean;
  hints: number;
  ms: number;
  at: number;
  sessionId?: string;
  /** Whether the theme was visible while solving. */
  labelled: boolean;
}

export interface SessionItem {
  exerciseId: string;
  exercise: Exercise;
  reason: string;
  done?: { correct: boolean; hints: number };
}

export interface TrainingSession {
  id: string;
  profileId: string;
  createdAt: number;
  finishedAt?: number;
  minutes: number;
  pace: Pace;
  difficulty: Difficulty;
  focus: SkillId | 'auto';
  items: SessionItem[];
  closing: { label: string; to: string; reason: string } | null;
}

export type Difficulty =
  'auto' | 'foundation' | 'beginner' | 'developing' | 'intermediate' | 'advanced' | 'expert';

export interface RepertoireLine {
  id: string;
  profileId: string;
  color: Color;
  name: string;
  eco: string;
  moves: string[];
  createdAt: number;
  box: number;
  dueAt: number;
}

export interface SavedPosition {
  id: string;
  profileId: string;
  fen: string;
  label: string;
  kind: 'saved' | 'brilliant';
  gameId?: string;
  ply?: number;
  createdAt: number;
}
