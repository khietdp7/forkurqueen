# How the app decides things

Everything here is original, runs on the device and is deterministic for a given engine budget. None of it reproduces another site's formulas. Constants live in code; this file explains them. If you change one, change both, and bump `ANALYSIS_VERSION` when stored results would mean something else.

## Engine

Stockfish 19 lite (single-threaded WASM) in a worker. Scores are stored from White's side.

| Preset | Nodes per position | Lines | Verification |
| --- | --- | --- | --- |
| Quick | 40,000 | 2 | 2× |
| Standard | 250,000 | 3 | 4× |
| Deep | 1,000,000 | 3 | 3× |

Presets live in `core/analysis/pipeline.ts`, and the performance setting scales them. Free analysis also has an expert mode with a budget the user sets. A move is searched again at the verification budget when it loses at least 0.04 or the best move leads by at least 0.12, so every inaccuracy, mistake and blunder is checked twice. Node budgets make results repeatable; a different budget can still give a different answer.

Reviews run on a pool of engines (`core/engine/pool.ts`): half the processor cores, at most three, or up to six in high performance. Each position is still searched by one engine. With a single engine the budgets are halved. On one 33-ply game, three engines searched 30.0 million positions in the 22.8 seconds one engine needed for 12.0 million with the previous budget. Quick reviews double the budget for the second look instead of quadrupling it: on two games (277 plies, three engines) that took 7.8 instead of 12.2 seconds per game and named 46 of the same 50 mistakes, with 5 others.

What-if boards and free analysis judge a move with the same code (`core/analysis/judge.ts`) from one search of 300,000 positions before and after it. Without a second search they never call a move brilliant or great.

## What a move does (`core/tactics/idea.ts`)

Every move gets a reason when a fact supports one, checked in this order: checkmate, stopping a mating threat, captures (exchange result and engine line must agree), promotion, castling, answering check, saving a piece, new threats, check, then development, open files, the centre, active kings, passed pawns and reach. If the move itself shows nothing, the engine's own next move in the line may: "prepares h4, which attacks the bishop". Otherwise the text says there is no single reason.

## Expected score

`E = 1 / (1 + exp(-cp / 230))`, from 0 (lost) to 1 (won), and mate counts as 0 or 1. **Loss** is the drop in E caused by a move. Working in expected score means a pawn matters in an equal game and hardly at all in a decided one. The 230 is a design choice, not fitted to human results.

## Move classes (`core/classification/classify.ts`)

| Class | Rule |
| --- | --- |
| Forced | only legal move |
| Book | in the opening data and loss < 0.06 |
| Best, excellent, good | loss < 0.005, 0.02, 0.05 |
| Inaccuracy, mistake, blunder | loss < 0.10, < 0.20, otherwise |
| Missed chance | the opponent had just lost ≥ 0.10, this move gives back ≥ 0.10, and it is not worse than 0.40 afterwards |
| Great | verified, best move leads the second by ≥ 0.15, game still contested, not a plain recapture |
| Brilliant | verified, gives up ≥ 2 pawns of material, still ≥ 0.5 afterwards, second choice < 0.9, lead > 0.02 |

## Accuracy

Per move `100 × exp(-4.5 × loss)`. Per game `0.7 × mean + 0.3 × mean of the worst quarter`, so one disaster is not averaged away. Book and forced moves are not scored, and under 5 scored moves there is no number. It is not comparable with other sites.

## Why a move was bad (`core/tactics`)

Causes are tried from most to least concrete: allowed mate, missed mate, moved into a capture, ignored a threat, left something hanging, allowed a tactic, missed a win, bad trade. Exchanges are settled by simulating legal captures, so pins count. Moving a safe piece onto a square where a legal capture wins it counts by itself, even if the engine would first play something else; other material causes compare the played line with the better one. A motif is *verified* only if the engine line wins the material it claims.

When no tactic explains the loss, `purpose.ts` states one visible fact about the better move: it wins or saves material in the line, castles, rescues an attacked piece, develops, takes an open file, claims the centre, activates the king or pushes a passed pawn. If none applies, the coach says it does not know and shows the line.

Not detected: overloading, deflection, zwischenzug, and long-term plans.

## Skill evidence (`core/player-model/evidence.ts`)

One row per chance to show a skill, successful or not, with id `game:ply:skill`, so re-analysis replaces rather than adds.

Success means a loss under 0.05 unless noted. *Contested* means E between 0.05 and 0.97.

| Skill | Counts when | Success, if different |
| --- | --- | --- |
| Opening | opening phase, scenario games excluded | |
| Tactics | contested, best move forcing and ahead by ≥ 0.10, motif verified, not a recapture | |
| Calculation | contested, best move quiet and ahead by ≥ 0.08, not a recapture | |
| King safety | contested, checkmate is threatened | loss < 0.10 |
| Threats | contested, something worth ≥ 2 pawns is threatened | loss < 0.10 |
| Material | every contested move | nothing given away (moved into a capture, left hanging, bad trade) |
| Defence | E between 0.05 and 0.40 | |
| Conversion | E between 0.80 and 0.995 | |
| Endgame | contested, endgame phase | |
| Time | 20+ own moves with clocks, once per game | fewer than 5 moves made under 10 s or 8% of the base time |

## Skill estimates (`core/player-model`)

- Beta prior with mean 0.7 and weight 4, then weighted successes and failures.
- Chances in one game are not independent, so sample size shrinks by a clustering factor (ρ = 0.1).
- The band shown is a 90% Wilson interval.
- Confidence: *insufficient* under 3 games or 6 effective chances, *low* if the band is wider than 0.30, *medium* if wider than 0.17 or under 10 games, otherwise *high*.
- Views: current form (half-life 14 days), established (90 days), lifetime, competitive only, sparring only.
- Evidence weight: rated outside games 1, unrated 0.9, blind sparring 0.85, sparring and diagnostic 0.8, targeted and scenario 0.55, assisted 0.3.
- Skills are ordered by expected points lost per game, not by success rate. Rates are not comparable between skills.

There is no reference population offline, so nothing is called above or below average.

## Sparring strength

Glicko-1, replayed from all counted sparring games. Opponents have deviation 120 because their strength is itself an estimate; the player's never drops below 55. Starting values come from the stated experience (500, 850, 1300, 1750, 2100, deviation 320), a self-reported rating (220) or a Chess.com rating (150). Assisted and scenario games never count.

## Opponents (`core/opponents`)

Each move: opening book, then possibly a **lapse** (judges by surface features only), otherwise **judgement** (engine candidates plus noise and style taste, capped by a maximum concession). Mate in one is rarely missed, and technique improves against a nearly bare king. Limits come from the table in `strength.ts` and are fixed for the whole game.

Self-play results behind the table (`npm run calibrate`, target gap 300):

| Pair | Score of the stronger | Implied gap |
| --- | --- | --- |
| 600 v 300 | 31.5 / 36 | 338 |
| 900 v 600 | 31 / 36 | 317 |
| 1200 v 900 | 31 / 36 | 317 |
| 1500 v 1200 | 31 / 36 | 317 |
| 1800 v 1500 | 28.5 / 36 | 232 |
| 2100 v 1800 | 32 / 36 | 361 |
| 2400 v 2100 | 29.5 / 36 | 263 |

With 36 games a pair, each gap can easily be off by 100 or more. Against Stockfish limited with `UCI_Elo` at 60 ms a move, the 1500 setting scored 12 / 20 against 1500 and the 1900 setting 17 / 20 against 1900, so upper settings may play stronger than their label on that scale. None of this is calibrated against people, which is why the app says "about".

## Training (`core/training`)

Priority is the weighted sum of frequency .25, severity .20, recent trend .15, exercise failures .15, retention .10, goals .10, variety .05. A skill with few exercises of its own passes 0.8 of its priority to related ones.

Spaced repetition uses 7 boxes at 0, 1, 3, 7, 16, 35 and 80 days. A failure drops two boxes, using a hint holds, and answering early never promotes. Difficulty numbers on puzzles are estimated from line length, quietness and distractors, not from human results.
