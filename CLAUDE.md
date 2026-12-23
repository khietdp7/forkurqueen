# Fork Ur Queen

Local-first chess improvement app: play → analyse → understand → personalise → train → reassess. React 19, TypeScript, Vite, Dexie (IndexedDB), zustand, chess.js, Stockfish WASM. No backend.

Read `PROGRESS.md` for the current state and next task, `INTELLIGENCE.md` before changing any formula.

## Commands

- `npm run dev`, `npm run build`, `npm run preview`
- `npm run check` before every commit; `npm run format` fixes style
- `npm run e2e` (production build on :4173, real Stockfish; about 4 minutes)
- `npx vitest run tests/unit` for a fast loop

## Layout

- `src/core/`: pure logic, no React and no storage. `analysis/pipeline.ts` is the only game analyser.
- `src/services/`: engine singleton and analysis queue (`runtime.ts`), storage, Chess.com client, PGN.
- `src/features/<area>/`: pages. `src/components/`: board, solver, shared UI. `src/data/`: openings, puzzles, lessons, endgames.
- `src/styles/base.css`: all tokens and classes. `src/i18n/`: navigation strings; most copy is still inline.
- `scripts/`: data builders and calibration, run in Node with the same engine file.

## Rules

- Never invent statistics. No evidence means saying so. Every claim about a position comes from a legal line, exchange result or search.
- Bump `ANALYSIS_VERSION` when analysis meaning changes. Add a Dexie `version()` for schema changes, never edit a shipped one.
- Opponent strength never changes during a game. Assisted and scenario games are not rated.
- Treat PGN headers, names and backups as untrusted text. No `dangerouslySetInnerHTML`.
- Chess.com: public API only, serial requests, user-triggered. No scraping, credentials, polling or help in live games.
- Nothing appears in navigation until it works.
- Do not deploy, change repository visibility, merge to the default branch or force-push without approval.
- Tests must cover board logic with real positions; shipped positions are checked by `tests/integration/content.test.ts`.

## Design

Dark violet-black, violet structure, gold for the one thing that matters. Sentence case, short sentences, no emojis, no stat-card grids, no decoration that pretends to be data. Feedback never relies on colour alone.

## Skills

`.claude/skills/` holds six project skills (engine, intelligence, sparring, player model, pedagogy, training) and six reviewed third-party ones listed in `SOURCES.md`.
