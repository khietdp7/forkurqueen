---
name: adaptive-sparring
description: Design and calibration rules for Fork Ur Queen's generated opponents. Use when changing opponent strength, playing styles, matchmaking, thinking time, sparring modes, the live game session or the sparring rating, or when opponents feel too strong, too weak, robotic or unable to finish games.
---

# Adaptive sparring

`choose.ts` layers: book, wide MultiPV search, lapse (a move that looks fine at a glance), judgement (noise plus taste), mop-up technique. Strength is `strength.ts`; personality is `archetypes.ts`.

## Rules

- Weak play must look human: miss a long-range attacker, not shuffle at random. Tune lapses before noise.
- Personality only chooses among moves the player would consider anyway.
- Same seed and position, same move. Keep all randomness in the seeded generator.
- Strength never changes during a game. Tell the player nothing is adjusted, and keep that true.
- Blind mode hides strength and style until the end, everywhere on the page.
- Assisted (guided) and scenario games never move the sparring rating.
- Archetype choice for a weakness is `TESTS` in `Sparring.tsx`; keep its evidence weight lower than random games.

## Calibrating

1. `npm run calibrate -- <low> <high> <games>` for neighbouring strengths; `npm run calibrate -- anchor <elo> <stockfishElo> <games>` against limited Stockfish.
2. Use at least 36 games per pair and treat the result as rough. Run pairs in parallel, two at a time.
3. Check endings too: strong enough opponents must win KQ v K and KR v K.
4. Record results and sample sizes in `INTELLIGENCE.md`. Never present them as human ratings.

## Validate

`npx vitest run tests/unit/sparring.test.ts` and `npx playwright test tests/e2e/play.spec.ts`.
