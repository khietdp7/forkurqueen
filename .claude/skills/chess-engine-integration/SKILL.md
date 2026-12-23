---
name: chess-engine-integration
description: Rules for working with Stockfish in Fork Ur Queen. Use whenever code touches src/core/engine, the UCI protocol, the engine worker, search budgets, evaluation caching, mate scores, or anything that shows or stores an engine score, and when an engine call hangs, returns stale results or freezes the page.
---

# Chess engine integration

One `Engine` instance (`src/services/runtime.ts`) owns one worker and serialises every search by priority. Never create a second worker or post UCI text from a component.

## Invariants

- Scores are always from White's side. `parseInfo` flips them once; nothing downstream flips again.
- Mate is `{ kind: 'mate', moves, winner }`. Never fold it into centipawns except inside a local sort key.
- A result belongs to a `positionKey` (FEN plus moves). Check it before showing a result; `useLiveEval` does.
- Send history as `position fen … moves …` so repetitions are seen.
- Ignore `lowerbound`/`upperbound` lines and MultiPV rows from an unfinished depth.
- Every search accepts an `AbortSignal`. Cancelling sends `stop` and waits for `bestmove` before the next `go`.
- Priorities: 0 opponent moves and hints, 1 live board, 4 background analysis.
- Budgets are in nodes, not time, so results are repeatable across devices.

## Changing the engine build

1. Replace both files in `public/engine/`, keep `package.json` there (`"type": "commonjs"`) and COPYING.txt.
2. Update `THIRD_PARTY_NOTICES.md` with version and source.
3. The build must be single-threaded: GitHub Pages cannot send the headers that threads need.

## Validate

- `npx vitest run tests/unit/engine.test.ts tests/integration/engine-pipeline.test.ts` (real WASM, including cancellation).
- `npx playwright test tests/e2e/play.spec.ts` for the worker in a real browser.
- After changing budgets, time a 40-move game before claiming a speed.
