---
name: adaptive-training
description: How Fork Ur Queen chooses, schedules and grades exercises. Use when changing training sessions, recommendations, spaced repetition, difficulty targeting, puzzle selection or generation, the exercise solver, or the transfer comparison between exercises and games.
---

# Adaptive training

`buildSession` mixes due reviews (at most 40%), the player's own mistakes (at most a third) and fresh positions near the target rating. `skillPriorities` weighs evidence; weights are hypotheses listed in `INTELLIGENCE.md`.

## Rules

- Each item carries a true, specific reason. If there is no evidence yet, say it is broad practice.
- A mistake becomes an exercise only if a deeper search confirmed it and the best move is clearly separate from the third choice.
- Never mark a sound alternative wrong. The solver asks the engine before rejecting an unexpected move.
- Hints hold an item in place; failure moves it back two boxes; early repeats never promote.
- Hidden themes are the default. Record `labelled` when the theme was visible.
- Exercise success is not game success. Show both and call the comparison a hint.
- Difficulty numbers are estimates; do not call them ratings of the player.

## Puzzles

1. `npm run data:puzzles -- <seed> <games> <outfile>`; run different seeds in parallel.
2. For king safety, opening and calculation: `npm run data:puzzles -- focus <seed> <minutes> <outfile>`.
3. `npx vite-node scripts/verify-puzzles.ts -- <outfile> <shards…>` drops answers that a deeper, fresh search does not confirm.
4. `npx vite-node scripts/merge-puzzles.ts -- src/data/puzzles.json <verified…>` writes `src/data/puzzles.json`. Name the current file first, or its puzzles are lost.
5. Look at a sample of ten on a board before shipping.

## Validate

`npx vitest run tests/unit/training.test.ts tests/integration/content.test.ts` and `npx playwright test tests/e2e/improve.spec.ts`.
