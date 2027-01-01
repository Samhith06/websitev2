import Link from 'next/link';
import { pendingPayouts, recentPaidClaims } from '@/lib/store/milestones';
import {
  archivedPeriods,
  boardsAwaitingPayout,
  winnerPayouts,
  type StoredPeriod,
  type WinnerPayout,
} from '@/lib/store/periods';
import { dateTime, money, periodLabel } from '@/lib/format';
import { ClaimRow } from '@/components/admin/QueueRows';
import { CopyOne, CopyPayoutList, WinnerPaidButton } from '@/components/admin/PayoutList';
import { MarkBoardPaidButton } from '@/components/admin/AdminButtons';
import { devBypass, roleFor } from '@/lib/admin';
import { auth } from '@/auth';
import { staffRole } from '@/lib/admin-gate';

export const metadata = { title: 'Payouts' };
export const dynamic = 'force-dynamic';

/**
 * The payout queue.
 *
 * Razed has no API for sending tips, so every figure on this screen is
 * something Matty has to do by hand and then mark off. That makes this one of
 * the most-used screens in the staff area rather than an afterthought, which is
 * why it copies a whole month as a paste-ready list, tracks how long each one
 * has been waiting, and turns a row red past 48 hours.
 */
export default async function PayoutsPage() {
  // The layout's sign-in screen hides this page but would not stop its data being sent.
  if (!(await staffRole())) return null;
  const [claims, paidClaims, waiting, archive, session] = await Promise.all([
    pendingPayouts(),
    recentPaidClaims(),
    boardsAwaitingPayout(),
    archivedPeriods(3),
    devBypass() ? null : auth(),
  ]);
  const isOwner = devBypass() || roleFor(session?.user?.discordId ?? null) === 'owner';

  // Every board still being paid, then the last one that was, so a month does
  // not vanish the moment it is settled. A month recorded for its results alone
  // has nothing to pay, so it is skipped.
  const lastPaid = archive.find((period) => period.pot > 0);
  const boards = lastPaid ? [...waiting, lastPaid] : waiting;
  const payouts = await winnerPayouts(boards.map((board) => board.id));

  const waitingWinners = waiting.flatMap((board) =>
    winnersOf(board).map((row) => ({ ...row, paid: payouts.get(board.id)!.has(row.rank) })),
  );
  const boardDue = waitingWinners.filter((row) => !row.paid);
  const boardPaid = waitingWinners.length - boardDue.length;

  const claimsTotal = claims.reduce((sum, c) => sum + c.reward, 0);
  const boardTotal = boardDue.reduce((sum, r) => sum + r.prize, 0);
  const overdue = claims.filter((c) => c.hoursWaiting > 48).length;

  return (
    <>
      <div className="sec-head">
        <div>
          <span className="eyebrow">{claims.length + boardDue.length} to send by hand</span>
          <h1>Payouts</h1>
          <div className="sh-sub">
            Razed has no tips API, so every one of these is a tip sent on Razed and then marked off
            here. The site moves no money.
          </div>
        </div>
      </div>

      <div className="kpis">
        <div className="kpi">
          <div className="kl">Outstanding</div>
          <div className="kv g">{money(claimsTotal + boardTotal)}</div>
          <div className="kd">{claims.length + boardDue.length} payments</div>
        </div>
        <div className="kpi">
          <div className="kl">Overdue</div>
          <div className={`kv ${overdue ? 'w' : ''}`}>{overdue}</div>
          <div className="kd">waiting over 48 hrs</div>
        </div>
        <div className="kpi">
          <div className="kl">Milestone claims</div>
          <div className="kv b">{money(claimsTotal)}</div>
          <div className="kd">{claims.length} pending</div>
        </div>
        <div className="kpi">
          <div className="kl">Leaderboard</div>
          <div className="kv">{money(boardTotal)}</div>
          <div className="kd">
            {waitingWinners.length
              ? `${boardPaid} of ${waitingWinners.length} winners paid`
              : 'nothing waiting'}
          </div>
        </div>
      </div>

      {boards.length > 0 ? (
        boards.map((board) => (
          <BoardPayouts
            key={board.id}
            board={board}
            payouts={payouts.get(board.id)!}
            isOwner={isOwner}
          />
        ))
      ) : (
        <div className="emptyq" style={{ marginBottom: 20 }}>
          No frozen leaderboard yet. Freeze a month from the{' '}
          <a href="/admin/leaderboard">Leaderboard</a> screen and its winners appear here.
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      <h2 style={{ fontSize: 16 }}>Milestone claims</h2>
      <p className="small muted" style={{ marginBottom: 12 }}>
        Members are told to expect these within 24 hours of opening a ticket. Waiting time counts
        from the claim, so a red row may just mean they have not opened one yet. Amounts and the Copy button use the 100% rate, so check the wager split on their ticket
        first: 50% for Originals, 100% for slots or at least 60% slots.{' '}
        <a href="/admin/claims">Every claim by month →</a>
      </p>
      {claims.length === 0 ? (
        <div className="emptyq">Nothing waiting.</div>
      ) : (
        claims.map((row) => <ClaimRow key={row.claimId} row={row} />)
      )}

      {paidClaims.length > 0 ? (
        <>
          <h2 style={{ marginTop: 26, fontSize: 16 }}>Recently paid claims</h2>
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Razed</th>
                  <th>Tier</th>
                  <th>Reward</th>
                  <th>Status</th>
                  <th>Marked</th>
                </tr>
              </thead>
              <tbody>
                {paidClaims.map((claim) => (
                  <tr key={claim.claimId}>
                    <td>
                      <Link href={`/admin/users/${claim.userId}`}>{claim.username}</Link>
                    </td>
                    <td>{claim.razedUsername ?? '—'}</td>
                    <td className="n">{money(claim.threshold)}</td>
                    <td className="n g">{money(claim.reward)}</td>
                    <td>
                      <span className="tag green">Paid</span>
                    </td>
                    <td className="small muted">
                      {claim.paidAt ? dateTime(claim.paidAt) : '—'}
                      {claim.paidBy ? ` by ${claim.paidBy}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </>
  );
}

/** The places on a board that won something. */
function winnersOf(board: StoredPeriod) {
  return (board.frozenStandings ?? []).filter((row) => row.prize > 0);
}

/** One board's winners, each showing whether their tip has been sent. */
function BoardPayouts({
  board,
  payouts,
  isOwner,
}: {
  board: StoredPeriod;
  payouts: Map<number, WinnerPayout>;
  isOwner: boolean;
}) {
  const label = periodLabel(board.startsAt, board.endsAt);
  const winners = winnersOf(board);
  // Closing a board says every winner on it was tipped, ticked off or not.
  const closed = board.status !== 'frozen';
  const unpaid = closed ? [] : winners.filter((row) => !payouts.has(row.rank));
  const allPaid = unpaid.length === 0;
  // Boards frozen before the real name was stored have only the masked one, so
  // those rows still need the Razed wagerers screen. Said once, plainly, rather
  // than leaving a row of stars looking like a bug.
  const someMasked = winners.some((row) => !row.username);

  return (
    <div
      className="card"
      style={{ borderColor: closed ? undefined : 'var(--edge-hot)', marginBottom: 20 }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h2 style={{ fontSize: 15, marginBottom: 3 }}>
            {label} leaderboard{' '}
            <span className={`tag ${allPaid ? 'green' : 'warn'}`}>
              {closed
                ? 'Payment complete'
                : allPaid
                  ? 'All winners paid'
                  : `${winners.length - unpaid.length} of ${winners.length} paid`}
            </span>
          </h2>
          <div className="small muted">
            {board.frozenAt ? `Frozen ${dateTime(board.frozenAt)} · ` : ''}standings are immutable ·{' '}
            {winners.length} winners
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <CopyPayoutList
            label="Copy unpaid as list"
            rows={unpaid.map((r) => ({ username: r.username ?? r.maskedUsername, amount: r.prize }))}
          />
          {/* The last step of a month: closes its claims and adds it to Past winners. */}
          {!closed && isOwner ? (
            <MarkBoardPaidButton periodId={board.id} label={label} unpaid={unpaid.length} />
          ) : null}
        </div>
      </div>

      <div className="divider" />

      {winners.map((row) => {
        const name = row.username ?? row.maskedUsername;
        const payout = payouts.get(row.rank);
        const paid = closed || Boolean(payout);
        return (
          <div className="qrow" style={{ marginBottom: 7 }} key={row.rank}>
            <div>
              <div className="qm">
                <span
                  className={`rank ${row.rank <= 3 ? `r${row.rank}` : ''}`}
                  style={{ display: 'inline-grid', verticalAlign: 'middle', marginRight: 8 }}
                >
                  {row.rank}
                </span>
                {name} <span style={{ color: 'var(--gold)' }}>{money(row.prize)}</span>{' '}
                <span className={`tag ${paid ? 'green' : 'warn'}`}>{paid ? 'Paid' : 'Not paid'}</span>
              </div>
              <div className="qd">
                Wagered <b>{money(row.wagered)}</b> ·{' '}
                {payout
                  ? `marked paid ${dateTime(payout.paidAt)} by ${payout.paidBy}`
                  : paid
                    ? 'paid when the board was closed'
                    : `send ${money(row.prize)} as a tip on Razed, then mark it here`}
              </div>
            </div>
            <div className="qacts">
              {paid ? null : <CopyOne username={name} amount={row.prize} />}
              {closed ? null : (
                <WinnerPaidButton
                  periodId={board.id}
                  rank={row.rank}
                  name={name}
                  paid={Boolean(payout)}
                />
              )}
            </div>
          </div>
        );
      })}

      <p className="small muted" style={{ marginTop: 12, marginBottom: 0 }}>
        {someMasked ? (
          <>
            Some names here are masked: this board was frozen before full usernames were recorded,
            and a frozen board is never re-queried. Look those up on the{' '}
            <a href="/admin/razed">Razed wagerers</a> screen. Boards frozen from now on carry the
            real name.
          </>
        ) : (
          <>
            Full Razed usernames, because a tip cannot be sent to a masked one. They stay masked
            everywhere a member can see.
          </>
        )}
      </p>
    </div>
  );
}
