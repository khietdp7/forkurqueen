---
name: chess-intelligence
description: How Fork Ur Queen judges and explains moves. Use when changing move classification, accuracy, expected score, tactical motif detection, mistake causes, key moments, or any sentence that claims something about a chess position, and when a review says something that looks wrong on the board.
---

# Chess intelligence

One pipeline: `src/core/analysis/pipeline.ts`. Every game goes through it, whatever its source. Formulas and thresholds are explained in `INTELLIGENCE.md`; change both together.

## Rules

- Judge by loss of expected score, not raw centipawns.
- A claim about the board needs evidence: a legal line, a static exchange result, or a second, deeper search. If none fits, the cause is `unclear` and the text says so.
- Serious errors are searched again deeper before they are shown, stored as exercises or counted.
- Motifs are proven by playing the line on, not by geometry alone. Mark geometric-only findings as such.
- Never name a motif the detector cannot find. See the list of undetected motifs in `INTELLIGENCE.md`.
- Bump `ANALYSIS_VERSION` when classification or evidence changes meaning. Old analyses are then offered for refresh.
- Do not copy or claim to match any other site's formulas.

## Fixing a wrong explanation

1. Turn the position into a failing test in `tests/unit/tactics.test.ts` or `classify.test.ts`. Check the fixture itself with the engine first: twice so far the fixture was wrong, not the code.
2. Fix the detector, not the sentence.
3. Run the integration test, which explains real games end to end.

## Validate

`npx vitest run tests/unit/tactics.test.ts tests/unit/classify.test.ts tests/integration/engine-pipeline.test.ts`
