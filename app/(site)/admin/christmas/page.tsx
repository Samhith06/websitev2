import Link from 'next/link';
import { AutoRefresh } from '@/components/site/AutoRefresh';
import { DrawSlot, OpenXmasForm, ReopenSwitch, TicketSwitches } from '@/components/admin/XmasControls';
import { staffRole } from '@/lib/admin-gate';
import { dateShort, money, periodLabel, relativeTime } from '@/lib/format';
import { currentPeriod } from '@/lib/store/periods';
import {
  MIN_WIN_WAGER,
  countsFromLabel,
  PLACES,
  featuredXmasRaffle,
  holdersOf,
  ordinal,
  rangeLabel,
  recentXmasRaffles,
  winnersOf,
} from '@/lib/store/christmas-raffle';

export const metadata = { title: 'Christmas raffle' };
export const dynamic = 'force-dynamic';

const STATUS_LABEL = {
  open: 'Issuing tickets',
  closed: 'Tickets closed · drawing',
  drawn: 'Drawn',
  cancelled: 'Cancelled',
} as const;

/**
 * Running the Christmas raffle: open it, let the sync issue tickets, close the
 * tickets on the day, then enter a randomly picked number. The holder of that
 * number is the winner, looked up here; if they are under the minimum wager,
 * the streamer repicks.
 */
export default async function AdminChristmasPage() {
  // The layout's sign-in screen hides this page but would not stop its data being sent.
  const role = await staffRole();
  if (!role) return null;
  const isOwner = role === 'owner';

  const [raffle, history, period] = await Promise.all([featuredXmasRaffle(), recentXmasRaffles(10), currentPeriod('monthly')]);
  const live = raffle != null && (raffle.status === 'open' || raffle.status === 'closed');
  const [holders, winners] = raffle ? await Promise.all([holdersOf(raffle.id), winnersOf(raffle.id)]) : [[], []];

  return (
    <>
      {raffle?.status === 'closed' ? <AutoRefresh seconds={8} /> : null}
      <div className="sec-head">
        <div>
          <span className="eyebrow">Moderation</span>
          <h1>Christmas raffle</h1>
          <div className="sh-sub">
            One ticket per {money(raffle?.ticketWager ?? 500)} wagered on the leaderboard. The public page is{' '}
            <Link href="/christmas">/christmas</Link>, where members see their own ticket numbers.
          </div>
        </div>
      </div>

      {!live ? (
        isOwner ? (
          period ? (
            <OpenXmasForm
              periodLabel={periodLabel(period.startsAt, period.endsAt)}
              year={new Date().getUTCFullYear()}
            />
          ) : (
            <div className="emptyq" style={{ marginBottom: 18 }}>
              Open a leaderboard period first: tickets are earned on its board.
            </div>
          )
        ) : (
          <div className="emptyq" style={{ marginBottom: 18 }}>
            Only the owner can open the Christmas raffle, since it sets the prizes.
          </div>
        )
      ) : null}

      {!raffle ? (
        <div className="emptyq">No Christmas raffle yet.</div>
      ) : (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
              <b style={{ fontSize: 15, marginRight: 4 }}>{raffle.title}</b>
              <span className={`tag ${live ? 'blue' : ''}`}>{STATUS_LABEL[raffle.status]}</span>
              <span className="tag">{periodLabel(raffle.periodStartsAt, raffle.periodEndsAt)} board</span>
              {raffle.countsFromMidPeriod ? (
                <span className="tag">Counting from {countsFromLabel(raffle)}</span>
              ) : null}
              <span className="tag gold">{money(raffle.ticketWager)} per ticket</span>
              {raffle.drawAt ? <span className="tag">Draw {dateShort(raffle.drawAt)}</span> : null}
            </div>

            <div className="kpis" style={{ marginBottom: 14 }}>
              <div className="kpi">
                <div className="kl">Tickets issued</div>
                <div className="kv b">{raffle.ticketCount.toLocaleString('en-US')}</div>
              </div>
              <div className="kpi">
                <div className="kl">Holders</div>
                <div className="kv g">{raffle.holderCount}</div>
              </div>
              <div className="kpi">
                <div className="kl">Last issued</div>
                <div className="kv w" style={{ fontSize: 18 }}>
                  {raffle.syncedAt ? relativeTime(raffle.syncedAt) : 'Never'}
                </div>
              </div>
            </div>

            {raffle.status === 'open' ? (
              <TicketSwitches raffleId={raffle.id} isOwner={isOwner} />
            ) : raffle.status === 'closed' ? (
              <ReopenSwitch raffleId={raffle.id} canReopen={winners.length === 0} isOwner={isOwner} />
            ) : null}
          </div>

          {raffle.status !== 'cancelled' ? (
            <div className="sec" style={{ marginBottom: 26 }}>
              <h2 style={{ fontSize: 15, marginBottom: 6 }}>The draw</h2>
              <p className="small muted" style={{ marginBottom: 12 }}>
                {raffle.status === 'open'
                  ? 'Close the tickets first, so the range is fixed. Then pick a number at random and pull it.'
                  : `Pick a number from #1 to #${raffle.ticketCount.toLocaleString('en-US')} at random and pull it. Whoever holds that ticket wins, if they have at least ${money(MIN_WIN_WAGER)} wagered${raffle.countsFromMidPeriod ? ` since ${countsFromLabel(raffle)}` : ' on this board'}. If they do not, press Repick winner and pull another number.`}
              </p>
              <div className={`xdraw${PLACES.length === 1 ? ' one' : ''}`}>
                {PLACES.map((place) => {
                  const won = winners.find((w) => w.place === place);
                  return (
                    <DrawSlot
                      key={place}
                      raffleId={raffle.id}
                      place={place}
                      label={ordinal(place)}
                      prize={raffle.prizes[place - 1]}
                      total={raffle.ticketCount}
                      minWager={MIN_WIN_WAGER}
                      open={raffle.status === 'closed'}
                      winner={
                        won
                          ? {
                              ticketNumber: won.ticketNumber,
                              razedUsername: won.razedUsername,
                              member: won.member?.username ?? null,
                              tickets: won.tickets,
                              wagered: won.wagered,
                            }
                          : null
                      }
                    />
                  );
                })}
              </div>
            </div>
          ) : null}

          {holders.length === 0 ? (
            <div className="emptyq">No tickets issued yet.</div>
          ) : (
            <div className="sec">
              <h2 style={{ fontSize: 15, marginBottom: 12 }}>Ticket holders</h2>
              <div className="tw">
                <table>
                  <thead>
                    <tr>
                      <th>Razed</th>
                      <th>Member</th>
                      <th>Wagered</th>
                      <th>Tickets</th>
                      <th>Numbers</th>
                    </tr>
                  </thead>
                  <tbody>
                    {holders.map((h) => (
                      <tr key={h.razedUsername}>
                        <td>{h.razedUsername}</td>
                        <td>
                          {h.member ? (
                            <Link href={`/admin/users/${h.member.userId}`}>{h.member.username}</Link>
                          ) : (
                            <span className="muted small">Not linked</span>
                          )}
                        </td>
                        <td className="n">{money(h.wagered)}</td>
                        <td className="n">{h.tickets}</td>
                        <td className="small" style={{ maxWidth: 380 }}>
                          {rangeLabel(h.ranges)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {history.length > 1 ? (
        <div className="sec" style={{ marginTop: 26 }}>
          <h2 style={{ fontSize: 15, marginBottom: 12 }}>Past raffles</h2>
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th>Raffle</th>
                  <th>Tickets</th>
                  <th>Status</th>
                  <th>Opened</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td>{h.title}</td>
                    <td className="n">{h.ticketCount}</td>
                    <td>{STATUS_LABEL[h.status]}</td>
                    <td className="small muted">{dateShort(h.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </>
  );
}
