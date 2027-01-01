'use client';

import { useState, useTransition } from 'react';
import { settleChatWeeks, stopChatBoard } from '@/app/(site)/admin/actions';

/** Owner only. Stopping asks first, because viewers see it straight away. */
export function ChatBoardSwitch({ stopped }: { stopped: boolean }) {
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();

  const run = (next: boolean) =>
    start(async () => {
      const r = await stopChatBoard(next);
      setNote(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      setConfirming(false);
    });

  return (
    <>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className={`tag ${stopped ? 'red' : 'green'}`}>{stopped ? 'Stopped' : 'Running'}</span>
        <button
          className={`btn sm ${stopped ? 'green' : 'danger'}`}
          type="button"
          disabled={pending}
          onClick={() => (stopped ? run(false) : setConfirming(true))}
        >
          {pending ? 'Saving…' : stopped ? 'Restart chat leaderboard' : 'Stop chat leaderboard'}
        </button>
        {note ? (
          <span className="small" style={{ color: note.ok ? 'var(--green)' : 'var(--red)' }}>
            {note.text}
          </span>
        ) : null}
      </div>

      {confirming ? (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Stop the chat leaderboard">
          <div className="mbox">
            <h2>Stop the chat leaderboard?</h2>
            <p>
              Chat messages stop scoring straight away, and viewers no longer see the chat leaderboard. Points already
              earned this week are kept and still pay out when the week ends. You can restart it at any time.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn ghost wide" type="button" onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button className="btn danger wide" type="button" disabled={pending} onClick={() => run(true)}>
                Stop it
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function SettleChatWeeksButton({ pending: owed }: { pending: number }) {
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
      <button
        className="btn gold sm"
        type="button"
        disabled={pending || owed === 0}
        onClick={() =>
          start(async () => {
            const r = await settleChatWeeks();
            setNote(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
          })
        }
      >
        {pending ? 'Paying…' : owed ? `Pay ${owed} finished week${owed === 1 ? '' : 's'} now` : 'Nothing to pay'}
      </button>
      {note ? (
        <span className="small" style={{ color: note.ok ? 'var(--green)' : 'var(--red)' }}>
          {note.text}
        </span>
      ) : null}
    </div>
  );
}
