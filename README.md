# Fork Ur Queen

Play smarter. Blunder less.

A free chess improvement app that runs entirely in your browser. Bring your finished games or spar with generated opponents, find out what really decided them, and train on your own mistakes. No account, no ads, no server, no limits.

- **Review** any game with Stockfish running on your device, explained in plain language.
- **Spar** with opponents that have their own strength, style and blind spots, optionally hidden until the end.
- **Chess DNA** shows which skills cost you points, with the evidence and the uncertainty.
- **Train** with sessions built from your mistakes, due reviews and new positions near your level.
- **Study** openings, endgames, short interactive lessons, or any position on a free analysis board.

Your data stays in this browser. Use Settings, Your data to back it up. The app contacts a server only when you ask it to import public games from Chess.com. It is not affiliated with or endorsed by Chess.com.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run check` | Lint, types, unit and integration tests, build |
| `npm run e2e` | Browser tests against the production build (first time: `npx playwright install chromium`) |
| `npm run build` | Static site in `dist/` |

## Host it

`dist/` is a plain static site with relative paths and hash routes, so it works from any folder, GitHub Pages included. No special headers are needed. Nothing is deployed automatically.

For GitHub Pages, set Settings > Pages > Source to "GitHub Actions" once, then run the "Deploy to GitHub Pages" workflow from the Actions tab. A private repository needs a paid GitHub plan for Pages, and the site itself is public either way.

## Learn more

- [INTELLIGENCE.md](INTELLIGENCE.md): how moves, skills, strength and recommendations are calculated, and their limits
- [PROGRESS.md](PROGRESS.md) and [ROADMAP.md](ROADMAP.md): current state and what comes next
- [CLAUDE.md](CLAUDE.md): architecture and rules for contributors
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): engine, pieces, data and fonts

## Licence

Fork Ur Queen is free software under the [GNU General Public License, version 3 or later](LICENSE). You may use, study, change and share it. If you distribute a version, share its source under the same licence. There is no warranty.

Bundled third-party parts keep their own licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
