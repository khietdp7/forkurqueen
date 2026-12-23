import { useRef, useState } from 'react';
import { useApp } from '@/app/store';
import { loadOpenings } from '@/core/chess/openings';
import { isAbort } from '@/core/engine/engine';
import { ChesscomError, createClient, usernameSchema } from '@/services/chesscom/client';
import { parsePgnFile } from '@/services/importer/pgn';
import { useQueue } from '@/services/runtime';
import { db } from '@/services/storage/db';
import { addGames } from '@/services/storage/repo';
import type { Game, PlayerProfile } from '@/types';

const client = createClient();
const MAX_FILE = 25_000_000;

/** Adds opening names, stores, and queues the newest games for a quick analysis. */
async function store(games: Game[]): Promise<{ added: Game[]; duplicates: number }> {
  const book = await loadOpenings();
  for (const g of games) {
    const o = g.initialFen.startsWith('rnbqkbnr/pppppppp/') ? book.identify(g.moves) : null;
    if (o?.line) g.opening = { eco: o.line.eco, name: o.line.name, ply: o.ply };
  }
  return addGames(games);
}

export function ImportPanel({ profile, onDone }: { profile: PlayerProfile; onDone: () => void }) {
  const [user, setUser] = useState(profile.chesscomUsername ?? '');
  const [limit, setLimit] = useState(50);
  const [pgn, setPgn] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean; details?: string[] } | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const autoAnalyze = useApp((s) => s.settings.autoAnalyze);

  const queue = (games: Game[]) => {
    if (!autoAnalyze || !games.length) return '';
    const newest = [...games].sort((a, b) => b.playedAt - a.playedAt).slice(0, 10);
    useQueue.getState().add(newest.map((g) => ({ gameId: g.id, preset: 'quick' })));
    return ` The newest ${newest.length === 1 ? 'one is' : `${newest.length} are`} being analysed now.`;
  };
  const report = (added: Game[], duplicates: number, extra = '') =>
    `${added.length ? `Added ${added.length} ${added.length === 1 ? 'game' : 'games'}.` : 'No new games.'}${duplicates ? ` ${duplicates} already here.` : ''}${extra}${queue(added)}`;

  const run = async (job: (signal: AbortSignal) => Promise<void>) => {
    ctl.current = new AbortController();
    setMessage(null);
    try {
      await job(ctl.current.signal);
    } catch (e) {
      setMessage(
        isAbort(e)
          ? { text: 'Import cancelled. Games already added are kept.' }
          : {
              text: e instanceof ChesscomError || e instanceof Error ? e.message : 'The import failed.',
              bad: true,
            },
      );
    } finally {
      setBusy(null);
    }
  };

  const chesscom = () =>
    run(async (signal) => {
      const parsed = usernameSchema.safeParse(user);
      if (!parsed.success) throw new Error(parsed.error.issues[0]!.message);
      const name = parsed.data;
      setBusy('Looking up the player…');
      const p = await client.player(name, signal);
      const ratings = await client.ratings(name, signal);
      await db.profiles.update(profile.id, { chesscomUsername: p.username, chesscomRatings: ratings });
      setBusy('Reading the list of months…');
      const months = await client.months(name, signal);
      if (!months.length) return setMessage({ text: 'This player has no public finished games yet.' });
      const added: Game[] = [];
      let duplicates = 0;
      let skipped = 0;
      let seen = 0;
      for (const m of months) {
        setBusy(`Fetching ${m.replace('/', '-')}. ${added.length} new so far…`);
        const r = await client.month(name, m, profile, signal);
        skipped += r.skipped;
        const batch = r.games.slice(0, limit - seen);
        seen += batch.length;
        const s = await store(batch);
        added.push(...s.added);
        duplicates += s.duplicates;
        if (seen >= limit) break;
      }
      await db.profiles.update(profile.id, { chesscomSyncedAt: Date.now() });
      setMessage({
        text: report(added, duplicates, skipped ? ` Skipped ${skipped} variant or unreadable games.` : ''),
      });
    });

  const importText = (text: string) =>
    run(async (signal) => {
      if (!text.trim()) throw new Error('Paste a PGN or choose a file first.');
      setBusy('Reading games…');
      const r = await parsePgnFile(
        text,
        { profile, source: 'pgn' },
        (d, t) => setBusy(`Reading game ${d} of ${t}…`),
        signal,
      );
      const s = await store(r.games);
      const unknown = s.added.filter((g) => !g.playerColor).length;
      setMessage({
        text: report(
          s.added,
          s.duplicates,
          unknown
            ? ` In ${unknown} we could not tell which side was you: open the game to choose, or add the name you play under in Settings.`
            : '',
        ),
        bad: !r.games.length,
        details: r.errors.slice(0, 5).map((e) => `Game ${e.index}: ${e.message}`),
      });
      if (r.games.length) setPgn('');
    });

  return (
    <section
      className="panel stack"
      aria-label="Import games"
      style={{ marginBottom: '2rem', '--gap': '1.25rem' } as React.CSSProperties}
    >
      <div className="cols" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(17rem, 1fr))' }}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void chesscom();
          }}
        >
          <h2>From Chess.com</h2>
          <label className="field">
            <span>Username</span>
            <input
              className="input"
              value={user}
              onChange={(e) => setUser(e.target.value)}
              maxLength={30}
              autoCapitalize="none"
              autoCorrect="off"
            />
          </label>
          <label className="field">
            <span>How many recent games</span>
            <select className="input" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
              {[10, 25, 50, 100, 250, 1000].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button className="btn primary" disabled={!!busy || !user.trim()}>
            {profile.chesscomSyncedAt ? 'Fetch new games' : 'Fetch games'}
          </button>
          <p className="small dim">
            Reads public, finished games only. Fork Ur Queen is independent and is not affiliated with or
            endorsed by Chess.com.
          </p>
        </form>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void importText(pgn);
          }}
        >
          <h2>From a PGN file</h2>
          <label className="field">
            <span>Choose a file with one or more games</span>
            <input
              className="input"
              type="file"
              accept=".pgn,.txt,application/x-chess-pgn"
              disabled={!!busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                if (f.size > MAX_FILE)
                  return setMessage({
                    text: 'That file is larger than 25 MB. Split it into smaller files.',
                    bad: true,
                  });
                void f.text().then(importText);
              }}
            />
          </label>
          <label className="field">
            <span>Or paste it here</span>
            <textarea
              className="input"
              value={pgn}
              onChange={(e) => setPgn(e.target.value)}
              spellCheck={false}
            />
          </label>
          <button className="btn" disabled={!!busy || !pgn.trim()}>
            Import pasted games
          </button>
        </form>
      </div>
      <div aria-live="polite" className="row">
        {busy && (
          <>
            <span>{busy}</span>
            <button className="btn" onClick={() => ctl.current?.abort()}>
              Cancel import
            </button>
          </>
        )}
        {message && !busy && (
          <div className={`note ${message.bad ? 'error' : 'gold'}`}>
            <p>{message.text}</p>
            {message.details?.map((d) => (
              <p key={d} className="small dim">
                {d}
              </p>
            ))}
          </div>
        )}
      </div>
      {!busy && (
        <button className="btn ghost" style={{ alignSelf: 'flex-start' }} onClick={onDone}>
          Close import
        </button>
      )}
    </section>
  );
}
