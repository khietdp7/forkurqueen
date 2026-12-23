import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Mascot } from '@/components/Mascot';
import { type SolveResult, Solver } from '@/components/Solver';
import { Page } from '@/components/ui';
import { SKILLS } from '@/core/player-model/evidence';
import { useProfile } from '@/hooks/data';
import { db } from '@/services/storage/db';
import type { SkillId } from '@/types';

export function Session() {
  const { id = '' } = useParams();
  const profile = useProfile();
  const session = useLiveQuery(() => db.sessions.get(id).then((s) => s ?? null), [id]);
  /** Stays on the finished exercise until the player moves on. */
  const [at, setAt] = useState<number | null>(null);
  if (session === undefined || !profile) return null;
  if (!session || session.profileId !== profile.id)
    return (
      <Page title="Session not found">
        <p>
          <Link to="/training">Build a new session</Link>
        </p>
      </Page>
    );

  const next = session.items.findIndex((i) => !i.done);
  const index = at ?? next;
  const done = session.items.filter((i) => i.done).length;

  if (session.finishedAt && at === null) {
    const right = session.items.filter((i) => i.done?.correct && !i.done.hints).length;
    const helped = session.items.filter((i) => i.done?.correct && i.done.hints).length;
    const missed = session.items.filter((i) => !i.done?.correct);
    const skills = [...new Set(missed.map((i) => i.exercise.skill))] as SkillId[];
    return (
      <Page title="Session finished">
        <div className="stack" style={{ alignItems: 'flex-start', maxWidth: '40rem' }}>
          <Mascot size={88} />
          <p style={{ fontSize: '1.125rem' }}>
            {right} solved on your own{helped ? `, ${helped} with a hint` : ''}, {missed.length} missed.
          </p>
          <p className="dim">
            {missed.length
              ? `The ones you missed come back soon${
                  skills.length
                    ? `, mostly ${skills
                        .map((s) => SKILLS[s].name.toLowerCase())
                        .slice(0, 2)
                        .join(' and ')}`
                    : ''
                }.`
              : 'They will return at growing intervals to make sure they stick.'}
          </p>
          {session.closing && (
            <div className="note gold">
              <p>{session.closing.reason}</p>
            </div>
          )}
          <div className="row">
            {session.closing && (
              <Link className="btn primary" to={session.closing.to}>
                {session.closing.label}
              </Link>
            )}
            <Link className="btn" to="/training">
              Back to training
            </Link>
          </div>
        </div>
      </Page>
    );
  }
  const item = session.items[index];
  if (!item) return null;

  const store = async (r: SolveResult) => {
    setAt(index);
    const items = session.items.map((x, i) => (i === index ? { ...x, done: r } : x));
    await db.sessions.update(session.id, {
      items,
      ...(items.every((x) => x.done) ? { finishedAt: Date.now() } : {}),
    });
  };
  return (
    <Page
      title="Training session"
      intro={`Exercise ${index + 1} of ${session.items.length}`}
      actions={
        <Link className="btn ghost" to="/training">
          Pause and leave
        </Link>
      }
      bare
    >
      <div
        className="progress"
        style={{ marginBottom: '1.5rem' }}
        role="progressbar"
        aria-label="Session progress"
        aria-valuemin={0}
        aria-valuenow={done}
        aria-valuemax={session.items.length}
      >
        <i style={{ width: `${(100 * done) / session.items.length}%` }} />
      </div>
      <Solver
        key={`${item.exerciseId}-${index}`}
        exercise={item.exercise}
        profileId={profile.id}
        sessionId={session.id}
        threatFirst={item.exercise.skill === 'threats'}
        header={<p className="note">{item.reason}</p>}
        onResult={(r) => void store(r)}
        onNext={() => setAt(null)}
        nextLabel={done >= session.items.length ? 'Finish' : 'Next exercise'}
      />
    </Page>
  );
}
