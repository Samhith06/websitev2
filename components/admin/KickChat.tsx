'use client';

import { useState, useTransition } from 'react';
import { disconnectKickChat } from '@/app/(site)/admin/actions';

/** Connects the Kick account the site writes in chat as. */
export function KickChat({ account, ready }: { account: string | null; ready: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!ready) {
    return (
      <p className="small" style={{ color: 'var(--warn)' }}>
        Add KICK_CLIENT_ID and KICK_CLIENT_SECRET to the site&rsquo;s settings on Railway first.
      </p>
    );
  }
  return (
    <div className="linkrow" style={{ borderTop: 0 }}>
      <span className="lk">{account ? `Writing in chat as ${account}` : 'No account connected'}</span>
      <span style={{ display: 'flex', gap: 8 }}>
        {/* A plain link: this leaves the site for Kick's own approval page. */}
        <a className={account ? 'btn sm ghost' : 'btn sm pri'} href="/api/kick/bot">
          {account ? 'Change account' : 'Connect a Kick account'}
        </a>
        {account ? (
          <button
            type="button"
            className="btn sm"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const result = await disconnectKickChat();
                setError(result.ok ? null : result.error);
              })
            }
          >
            {pending ? 'Disconnecting…' : 'Disconnect'}
          </button>
        ) : null}
        {error ? <span role="alert" className="small" style={{ color: 'var(--red)' }}>{error}</span> : null}
      </span>
    </div>
  );
}
