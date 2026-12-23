import { Chess } from 'chess.js';
import type { Game, GameAnalysis, GameSource, Motif, MoveAnalysis, SkillId, SkillOpportunity } from '@/types';
import { fenBefore } from '../chess/game';
import { expectedScore } from '../engine/score';
import { leadMotif } from '../tactics/cause';
import { threatsAgainst } from '../tactics/motifs';

export const SKILLS: Record<SkillId, { name: string; plain: string; means: string }> = {
  tactics: {
    name: 'Tactical vision',
    plain: 'spotting winning shots',
    means: 'A move that won material or forced mate was available. Did you find it?',
  },
  threats: {
    name: 'Threat awareness',
    plain: 'seeing what your opponent wants',
    means: 'Your opponent was threatening to win material. Did your move deal with it?',
  },
  material: {
    name: 'Piece safety',
    plain: 'keeping pieces protected',
    means: 'Every contested move. Did it avoid giving material away?',
  },
  calculation: {
    name: 'Calculation',
    plain: 'finding the one good quiet move',
    means: 'Only one quiet move held the position. Did you find it or something close?',
  },
  'king-safety': {
    name: 'King safety',
    plain: 'not getting mated',
    means: 'You were facing a mating threat. Did your move stop it?',
  },
  opening: {
    name: 'Opening play',
    plain: 'getting out of the opening in good shape',
    means: 'Each opening move. Did it keep your position healthy?',
  },
  defense: {
    name: 'Defending',
    plain: 'holding worse positions',
    means: 'You were worse but not lost. Did your move keep the damage down?',
  },
  conversion: {
    name: 'Converting wins',
    plain: 'finishing won games',
    means: 'You were clearly winning. Did your move keep it that way?',
  },
  endgame: {
    name: 'Endgames',
    plain: 'playing the endgame',
    means: 'Contested endgame moves. Did you hold your ground?',
  },
  time: {
    name: 'Clock handling',
    plain: 'managing your clock',
    means: 'Timed games of 20+ moves. Did you avoid playing on your last seconds?',
  },
};
export const SKILL_IDS = Object.keys(SKILLS) as SkillId[];

export const isAssisted = (g: Game) =>
  g.source === 'guided' ||
  (!!g.assistance && g.assistance.hints + g.assistance.takebacks + g.assistance.interventions > 0);

const isForcing = (san: string | null) => !!san && /[x+#=]/.test(san);

/** Which skill a given mistake belongs to; used to route it into training. */
export function skillOfMistake(m: MoveAnalysis): { skill: SkillId; motif?: Motif } {
  const c = m.cause;
  switch (c?.kind) {
    case 'missed-mate':
    case 'missed-win':
      return { skill: 'tactics', motif: c.motif };
    case 'allowed-mate':
      return { skill: 'king-safety', motif: c.motif };
    case 'ignored-threat':
    case 'allowed-tactic':
      return { skill: 'threats', motif: c.motif };
    case 'moved-into-capture':
    case 'left-hanging':
    case 'bad-trade':
      return { skill: 'material', motif: c.motif };
    default:
      return {
        skill:
          m.phase === 'opening'
            ? 'opening'
            : m.phase === 'endgame'
              ? 'endgame'
              : m.expectedBefore < 0.4
                ? 'defense'
                : 'calculation',
      };
  }
}

/**
 * Turns an analysed game into opportunity records: one row per chance to show a skill,
 * with success or failure. Ids are derived from game, ply and skill, so re-analysis
 * replaces rows instead of adding to the sample.
 */
export function extractOpportunities(game: Game, analysis: GameAnalysis): SkillOpportunity[] {
  const me = game.playerColor;
  if (!me) return [];
  const out: SkillOpportunity[] = [];
  const add = (ply: number, skill: SkillId, success: boolean, cost: number, motif?: Motif) =>
    out.push({
      id: `${game.id}:${ply}:${skill}`,
      profileId: game.profileId,
      gameId: game.id,
      ply,
      skill,
      motif,
      success,
      cost: success ? 0 : cost,
      source: game.source,
      assisted: isAssisted(game),
      rated: game.rated,
      timeClass: game.timeClass,
      playedAt: game.playedAt,
      version: analysis.version,
    });

  for (const m of analysis.moves) {
    if (m.color !== me || m.classification === 'forced') continue;
    const fen = fenBefore(game, m.ply);
    const e = m.expectedBefore;
    const contested = e > 0.05 && e < 0.97;
    const best = m.altLines[0];
    const second = m.altLines[1];
    const gap = best && second ? expectedScore(best.score, me) - expectedScore(second.score, me) : 0;
    const prev = game.moves[m.ply - 2];
    const recapture = !!prev && prev.san.includes('x') && m.bestUci?.slice(2, 4) === prev.uci.slice(2, 4);

    if (m.phase === 'opening' && !game.scenarioId) add(m.ply, 'opening', m.loss < 0.05, m.loss);
    if (m.classification === 'book') continue;

    if (contested && gap >= 0.1 && !recapture && best && isForcing(m.bestSan)) {
      const lead = leadMotif(fen, best.uci);
      if (lead?.confidence === 'verified') add(m.ply, 'tactics', m.loss < 0.05, m.loss, lead.motif);
    } else if (contested && gap >= 0.08 && !recapture && !isForcing(m.bestSan)) {
      add(m.ply, 'calculation', m.loss < 0.05, m.loss);
    }
    if (contested) {
      const threats = threatsAgainst(fen, me);
      const mate = threats.some((t) => t.kind === 'mate');
      if (mate) add(m.ply, 'king-safety', m.loss < 0.1, m.loss);
      else if (threats.some((t) => t.gain >= 2)) add(m.ply, 'threats', m.loss < 0.1, m.loss);
      const gaveAway = ['moved-into-capture', 'left-hanging', 'bad-trade'].includes(m.cause?.kind ?? '');
      add(m.ply, 'material', !gaveAway, m.loss);
    }
    if (e > 0.05 && e < 0.4) add(m.ply, 'defense', m.loss < 0.05, m.loss);
    if (e >= 0.8 && e < 0.995) add(m.ply, 'conversion', m.loss < 0.05, m.loss);
    if (m.phase === 'endgame' && contested) add(m.ply, 'endgame', m.loss < 0.05, m.loss);
  }

  const base = game.timeControl.baseMs;
  const mine = game.moves.filter((_, i) => new Chess(fenBefore(game, i + 1)).turn() === me);
  if (base && mine.length >= 20 && mine.every((m) => m.clockMs !== undefined)) {
    const limit = Math.max(10_000, base * 0.08);
    const rushed = mine.filter((m) => m.clockMs! < limit);
    const cost = analysis.moves
      .filter((m) => m.color === me && rushed.some((r) => r.ply === m.ply))
      .reduce((s, m) => s + m.loss, 0);
    add(rushed[0]?.ply ?? mine[mine.length - 1]!.ply, 'time', rushed.length < 5, Math.min(1, cost));
  }
  return out;
}

/** Initial evidence weights (hypotheses, see INTELLIGENCE.md). */
export function sourceWeight(o: Pick<SkillOpportunity, 'source' | 'assisted' | 'rated'>): number {
  if (o.assisted) return 0.3;
  const w: Record<GameSource, number> = {
    chesscom: o.rated ? 1 : 0.9,
    pgn: o.rated ? 1 : 0.9,
    'sparring-blind': 0.85,
    sparring: 0.8,
    diagnostic: 0.8,
    adaptive: 0.55,
    scenario: 0.55,
    guided: 0.3,
  };
  return w[o.source];
}
