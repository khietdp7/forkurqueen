---
name: player-modeling
description: Evidence rules behind Chess DNA in Fork Ur Queen. Use when changing skills, opportunities, confidence, trends, perspectives, habits, stages, source weights or any statement about the player's strengths and weaknesses, and when adding a new statistic about the player.
---

# Player modelling

Pipeline: analysed game → `extractOpportunities` → `assess` → `rankWeaknesses`. A skill is measured only where the player had a chance to show it.

## Rules

- Every row needs a denominator: count the chances that were taken as well as the ones missed.
- Row ids are game, ply and skill. Re-analysis replaces rows; it must never add evidence.
- Many chances in one game are not independent. Keep the clustering correction.
- Show the interval and the confidence, not a bare score. Below the threshold, say there is not enough evidence and show how much there is.
- Assisted games and scenarios count less. Competitive and sparring evidence can always be viewed apart.
- Do not invent percentiles, averages or comparisons: there is no reference population offline.
- Describe behaviour ("castles by move 10 in 7 of 9 games"), never character.
- Every weakness shown must link to positions that support it.

## Adding a skill

1. Add it to `SkillId` and `SKILLS` with a plain-language meaning.
2. Emit success and failure rows in `extractOpportunities`, with a test for both.
3. Route its mistakes in `skillOfMistake`, and check `RELATED` in `training/plan.ts` so it can be trained.
4. Bump `ANALYSIS_VERSION`.

## Validate

`npx vitest run tests/unit/player-model.test.ts tests/integration/storage.test.ts`
