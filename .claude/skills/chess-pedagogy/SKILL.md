---
name: chess-pedagogy
description: Voice and teaching standards for all chess text in Fork Ur Queen. Use when writing or editing coaching sentences, lessons, hints, endgame methods, summaries, empty states or spoken feedback, or when adding lesson or practice positions.
---

# Chess pedagogy

## Say it so it can be used

- Order: what happened, why it matters, what to look for next time.
- Beginner text uses no jargon without showing it on the board. Intermediate may name motifs. Advanced may give lines and numbers.
- One idea per message. Prefer a question or a task over a paragraph.
- Hints go from general to specific: threat, then piece, then move.
- Tease the move, never the player. The roast coach follows the same facts as everyone else.
- The coach's style changes tone only. It adds no chess claims.
- No streak pressure, no shame, no fake praise.

## Content quality

- Lessons live in `src/data/lessons.ts`, practice positions in `src/data/endgames.ts`.
- Every position is playable, not only described, and every accepted answer is checked by the engine.
- If several moves are equally good, accept them all or choose a sharper position.
- Mark practice results `known` only for established theory; otherwise `engine`.
- Write originals. Do not copy lesson text or annotated examples from books or sites.

## Validate

`npx vitest run tests/integration/content.test.ts`, then play the lesson once in the browser at phone width.
