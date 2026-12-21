import Link from 'next/link';
import { money, ordinal } from '@/lib/format';
import type { RacePosition } from '@/lib/store/race-position';

/**
 * The signed-in member's own place on the wager race, above the table.
 *
 * Everyone else on the board is masked; this card is the one place the member
 * sees their own Razed name next to their own figures.
 */
export function YourRacePosition({ position }: { position: RacePosition }) {
  if (position.state !== 'ranked') {
    return (
      <div className="card chat-you lb-you">
        <span className="tag blue">You</span>
        <div className="small muted">{notice(position)}</div>
      </div>
    );
  }

  const { rank, wagered, prize, chasing, leadBy, toPrizes, username } = position;
  return (
    <div className="card chat-you lb-you on" aria-label={`Your position: ${ordinal(rank)}`}>
      <span className="tag blue">Your position</span>
      <div className="lb-you-rank">
        {ordinal(rank)}
        <small>as {username}</small>
      </div>
      <div className="chat-you-figs">
        <div>
          <b>{money(wagered)}</b>
          <span>Wagered</span>
        </div>
        <div>
          <b className={prize ? 'g' : undefined}>{prize ? money(prize) : '—'}</b>
          <span>Prize if it ended now</span>
        </div>
        {chasing ? (
          <div>
            <b>{money(chasing.gap)}</b>
            <span>Behind {ordinal(chasing.rank)}</span>
          </div>
        ) : leadBy != null ? (
          <div>
            <b>{money(leadBy)}</b>
            <span>Ahead of 2nd</span>
          </div>
        ) : null}
        {toPrizes ? (
          <div>
            <b>{money(toPrizes.gap)}</b>
            <span>To reach {ordinal(toPrizes.rank)} (last paid)</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function notice(position: Exclude<RacePosition, { state: 'ranked' }>) {
  switch (position.state) {
    case 'signed-out':
      return (
        <>
          <Link href="/api/auth/signin?callbackUrl=/leaderboard">Sign in</Link> and link your Razed
          account to see your position on the board.
        </>
      );
    case 'no-link':
      return (
        <>
          <Link href="/profile">Link your Razed account on your profile</Link> to see your position
          on the board.
        </>
      );
    case 'pending':
      return 'Your Razed link is waiting on a mod. Your position shows here once it is approved.';
    case 'unavailable':
      return 'We could not find your place on the board from Razed just now. Try again in a few minutes.';
    case 'not-on-board':
      return `Playing as ${position.username} — no wager under the code this race yet, so you are not on the board.`;
  }
}
