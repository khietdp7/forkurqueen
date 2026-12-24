# Progress

Milestones 0 to 6 are built. Read [ROADMAP.md](ROADMAP.md) for what is left.

## Works today

- Import PGN by file or paste, analyse locally with pause, resume and cancel, review with explanations and retries.
- Reviews explain every move, good or bad, with a what-if board: the better line, what goes wrong, or a move of your own, judged on the spot.
- Sparring: random, five-game diagnostic, target a weakness, guided, and scenario positions.
- In sparring games: premoves, captured pieces with the points lead, stepping back through earlier moves, flipping the board, and a rematch with colours swapped. Reviews show captured pieces too.
- Chess DNA with evidence per skill, training sessions, spaced repetition, puzzles, threat vision, calculation trainer.
- Openings (explorer, repertoire, doctor), endgames against the engine, academy, collection, free analysis.
- Multiple local profiles, backup and restore, PGN export, themes, board and piece choices, performance modes.

## Checked how

- `npm run check`: unit and integration tests, some with the real engine. Every shipped lesson, endgame and arena is verified by search.
- `npm run e2e`: Chromium against the production build. Guest plays a full game and reviews it; import, analyse, retry, train, reload, back up, restore; guided game help.
- Looked at by eye: 1440×900 dark, 820×1180 light, 390×844 dark.

## Known limits

- Chess.com import is only partly checked live. Player, ratings and month list were read from the real API with the app's client. Monthly games answered 403 from the cloud machine (bot protection), so that step is tested with recorded-shape data only. Try it once from a normal browser.
- Never add request headers to the Chess.com client: its CORS rules allow none.
- Not tested in Safari or Firefox, or with a screen reader.
- Opponent strengths come from self-play and Stockfish anchors, not from people.
- Puzzle difficulty is estimated. Most calculation puzzles are one move deep, and few puzzles of any kind are hard.
- Overloading, deflection and zwischenzug are not detected.
- Most copy is inline, so translation needs an extraction pass.

## Next task

Check opponent strengths against real players' results, then add longer and harder puzzles.
