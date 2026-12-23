/**
 * Original puzzle set: positions from self-play between generated opponents, kept only when a
 * deep search shows one clearly best move. Usage: npm run data:puzzles -- <seed> <games> <outfile>
 * Add `focus` and minutes for king safety, opening and calculation only, from named openings:
 * npm run data:puzzles -- focus <seed> <minutes> <outfile>
 * Use `king` in place of `focus` for king safety alone, which is rare in ordinary play.
 * Merge shards into src/data/puzzles.json with scripts/merge-puzzles.ts.
 */
import { writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { parseBoard, material, other, turnOf } from '../src/core/chess/board';
import { epd } from '../src/core/chess/epd';
import { phaseOf, playUci, uciOf } from '../src/core/chess/game';
import { loadOpenings } from '../src/core/chess/openings';
import { MOTIF_INFO } from '../src/core/coaching/coach';
import { Engine } from '../src/core/engine/engine';
import { fromFen } from '../src/core/engine/position';
import { expectedScore, mateFor } from '../src/core/engine/score';
import { ARCHETYPE_IDS } from '../src/core/opponents/archetypes';
import { leadMotif, lineMaterial } from '../src/core/tactics/cause';
import { threatsAgainst } from '../src/core/tactics/motifs';
import { estimateDifficulty } from '../src/core/training/exercises';
import type { SkillId } from '../src/types';
import { createRng } from '../src/utils/rng';
import { nodeTransport } from './node-engine';
import { playGame } from './selfplay';

const [seed, games, out] = process.argv.slice(-3) as [string, string, string];
const mode = process.argv.at(-4);
/** `king` looks only for king safety, by trying every move that creates a mating threat. */
const king = mode === 'king';
const focus = mode === 'focus' || king;
const engine = new Engine(nodeTransport, undefined, 64);
const book = await loadOpenings();
const rng = createRng(Number(seed));
interface Row {
  id: string;
  fen: string;
  solution: string[];
  accepted: string[];
  themes: string[];
  skill: SkillId;
  rating: number;
}
const rows: Row[] = [];
const seen = new Set<string>();

/** Focus mode uses the definitions in player-model/evidence.ts and stops collecting a skill at its quota. */
const QUOTA = 18;
const wanted = (fen: string, ply: number): SkillId | null => {
  const threats = threatsAgainst(fen, turnOf(fen));
  const phase = phaseOf(fen, ply);
  const skill: SkillId | null = threats.some((t) => t.kind === 'mate')
    ? 'king-safety'
    : phase === 'opening'
      ? 'opening'
      : phase === 'middlegame' && !threats.some((t) => t.gain >= 2) && !new Chess(fen).inCheck()
        ? 'calculation'
        : null;
  return skill && rows.filter((x) => x.skill === skill).length < QUOTA ? skill : null;
};

const deep = (fen: string) => engine.evaluate(fromFen(fen), { nodes: 400_000, multipv: 4 });

async function consider(fen: string, prevTo: string, aim?: SkillId) {
  if (seen.has(epd(fen))) return;
  seen.add(epd(fen));
  const c = new Chess(fen);
  const me = c.turn();
  if (c.moves().length < 6) return;
  const quick = await engine.evaluate(fromFen(fen), { nodes: 15_000, multipv: 2 });
  if (quick.lines.length < 2) return;
  const q = quick.lines.map((l) => expectedScore(l.score, me));
  if (q[0]! - q[1]! < 0.16 || q[0]! < 0.42) return;
  const ply = c.moveNumber() * 2 - (me === 'w' ? 1 : 0);
  const phase = phaseOf(fen, ply);

  const solution: string[] = [];
  let accepted: string[] = [];
  let gap0 = 0;
  let line: string[] = [];
  const cur = new Chess(fen);
  for (let step = 0; step < 4; step++) {
    const r = await deep(cur.fen());
    const e = r.lines.map((l) => expectedScore(l.score, me));
    const best = r.lines[0]!;
    const mate = mateFor(best.score, me);
    // Any mating move counts on the last step; otherwise the move must stand alone.
    const near = r.lines.slice(1).filter((_, i) => e[0]! - e[i + 1]! < 0.03);
    const nextGap = e.length > near.length + 1 ? e[0]! - e[near.length + 1]! : 0;
    const clear = near.length === 0 && nextGap >= 0.15;
    if (step === 0) {
      if (!clear || e[0]! < 0.42) return;
      gap0 = nextGap;
      line = best.moves;
      accepted = [];
    } else if (
      !clear &&
      !(mate !== null && r.lines.filter((l) => mateFor(l.score, me) !== null).length === 1)
    )
      break;
    solution.push(best.moves[0]!);
    playUci(cur, best.moves[0]!);
    if (cur.isGameOver()) break;
    const reply = (await deep(cur.fen())).lines[0]!.moves[0]!;
    const forced =
      cur.inCheck() ||
      /x/.test(
        new Chess(cur.fen()).move({ from: reply.slice(0, 2), to: reply.slice(2, 4), promotion: reply[4] })
          .san,
      );
    if (!forced && mate === null) break;
    solution.push(reply);
    playUci(cur, reply);
    if (cur.isGameOver()) return; // the "solution" allowed the game to end by the other side
  }
  if (solution.length % 2 === 0) solution.pop();

  const first = c.moves({ verbose: true }).find((m) => uciOf(m) === solution[0])!;
  if (first.captured && first.to === prevTo && (aim || solution.length === 1)) return; // plain recapture
  const top = await deep(fen);
  const score = top.lines[0]!.score;
  const eBest = expectedScore(score, me);
  const mateIn = mateFor(score, me);
  const gain = lineMaterial(fen, line);
  const lead = leadMotif(fen, line);
  const quiet = !/[x+#=]/.test(first.san);
  const threats = threatsAgainst(fen, me);
  const m = material(parseBoard(fen));
  if (aim && (eBest > 0.97 || (mateIn !== null && mateIn > 0))) return;
  if (aim === 'calculation' && !quiet) return;
  let skill: SkillId;
  const themes: string[] = [];
  if (aim) {
    skill = aim;
    if (aim === 'king-safety') themes.push('mate threat');
  } else if (mateIn !== null && mateIn <= 6) {
    themes.push(`mate in ${mateIn}`);
    if (lead?.motif === 'back-rank') themes.push('back-rank mate');
    skill = 'tactics';
  } else if (threats.some((t) => t.kind === 'mate') && eBest < 0.75) skill = 'king-safety';
  else if (phase === 'endgame' && gain < 3) skill = 'endgame';
  else if (gain >= 1 && lead?.confidence === 'verified') skill = 'tactics';
  else if (threats.some((t) => t.gain >= 2) && eBest < 0.8) skill = 'threats';
  else if (m[me] < m[other(me)] || eBest < 0.5) skill = 'defense';
  else if (eBest > 0.8) skill = 'conversion';
  else if (phase === 'opening') skill = 'opening';
  else if (quiet) skill = 'calculation';
  else return;
  if (
    (skill === 'tactics' || (aim === 'opening' && gain >= 1 && lead?.confidence === 'verified')) &&
    lead &&
    lead.motif !== 'mate' &&
    lead.motif !== 'back-rank'
  )
    themes.push(MOTIF_INFO[lead.motif].name);
  if (quiet) themes.push('quiet move');
  if (first.promotion || solution.some((s) => s.length === 5)) themes.push('promotion');
  themes.push(phase);
  rows.push({
    id: `fuq-${aim ? 'f' : ''}${seed}-${rows.length}`,
    fen,
    solution,
    accepted,
    themes,
    skill,
    rating: estimateDifficulty({
      plies: mateIn ? Math.max(mateIn, (solution.length + 1) / 2) : (solution.length + 1) / 2,
      quiet,
      defensive: ['defense', 'threats', 'king-safety'].includes(skill),
      gap: gap0,
    }),
  });
}

const start = Date.now();
if (focus) {
  const until = start + Number(games) * 60_000;
  const lines = book.lines.filter((l) => l.moves.length >= 4 && l.moves.length <= 14);
  while (Date.now() < until && rows.length < (king ? QUOTA : QUOTA * 3)) {
    const c = new Chess();
    for (const san of rng.pick(lines).moves) c.move(san);
    // Each game has its own carelessness, so mistakes of every size turn up.
    const slack = 0.03 + rng.next() * 0.12;
    let wait = 0;
    let taken = 0;
    while (!c.isGameOver() && c.history().length < 70 && taken < 3 && Date.now() < until) {
      const ply = c.history().length + 1;
      const fen = c.fen();
      const r = await engine.evaluate(fromFen(fen), { nodes: 5_000, multipv: 6 });
      const e = r.lines.map((l) => expectedScore(l.score, c.turn()));
      // A first look rules out positions with several good moves before any real search.
      const promising = e.length > 1 && e[0]! - e[1]! >= 0.1 && e[0]! > 0.35 && e[0]! < 0.98;
      const aim = wait-- > 0 || !promising || king ? null : wanted(fen, ply);
      if (aim) {
        const before = rows.length;
        await consider(fen, c.history({ verbose: true }).at(-1)!.to, aim);
        if (rows.length > before) {
          taken++;
          wait = 6;
        }
      }
      if (king && ply > 12 && wait <= 0) {
        for (const m of c.moves({ verbose: true })) {
          if (m.captured || taken >= 3) continue;
          if (!threatsAgainst(m.after, turnOf(m.after)).some((t) => t.kind === 'mate')) continue;
          const look = await engine.evaluate(fromFen(m.after), { nodes: 5_000, multipv: 2 });
          const d = look.lines.map((l) => expectedScore(l.score, turnOf(m.after)));
          // The threat has to be a reasonable move, not a blunder that happens to threaten mate.
          if (d.length < 2 || d[0]! - d[1]! < 0.1 || d[0]! > 0.85) continue;
          const before = rows.length;
          await consider(m.after, m.to, 'king-safety');
          if (rows.length > before) {
            taken++;
            wait = 8;
            break;
          }
        }
      }
      const weights = e.map((x) => Math.exp((x - e[0]!) / slack));
      let roll = rng.next() * weights.reduce((a, b) => a + b, 0);
      const i = weights.findIndex((w) => (roll -= w) <= 0);
      playUci(c, r.lines[Math.max(0, i)]!.moves[0]!);
      if (Math.abs(e[0]! - 0.5) > 0.48) break; // decided
    }
    writeFileSync(out, JSON.stringify(rows));
  }
  const n = (s: SkillId) => rows.filter((x) => x.skill === s).length;
  console.log(`king safety ${n('king-safety')}, opening ${n('opening')}, calculation ${n('calculation')}`);
  engine.dispose();
  process.exit(0);
}
for (let g = 0; g < Number(games); g++) {
  const mk = () => ({
    name: '',
    avatarSeed: 0,
    band: '',
    elo: rng.int(700, 1900),
    archetype: rng.pick(ARCHETYPE_IDS),
    seed: rng.int(1, 1e9),
  });
  const { chess } = await playGame(mk(), mk(), engine, book, 160);
  const h = chess.history({ verbose: true });
  let taken = 0;
  for (let i = 9; i < h.length && taken < 5; i++) {
    const before = rows.length;
    await consider(h[i]!.after, h[i]!.to);
    if (rows.length > before) {
      taken++;
      i += 6;
    }
  }
  writeFileSync(out, JSON.stringify(rows));
  if (g % 5 === 0)
    console.log(
      `game ${g + 1}/${games}, ${rows.length} puzzles, ${Math.round((Date.now() - start) / 1000)}s`,
    );
}
engine.dispose();
process.exit(0);
