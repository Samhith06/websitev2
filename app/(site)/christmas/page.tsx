import type { Metadata } from 'next';
import Link from 'next/link';
import { currentUser } from '@/lib/player';
import { dateShort, maskUsername, money, periodLabel, relativeTime } from '@/lib/format';
import {
  featuredXmasRaffle,
  MIN_WIN_WAGER,
  countsFromLabel,
  ordinal,
  PLACES,
  rangeLabel,
  ticketsForUser,
  toRanges,
  winnersOf,
  type MyTickets,
  type Winner,
  type XmasRaffle,
} from '@/lib/store/christmas-raffle';
import { Countdown } from '@/components/ui/Countdown';
import { AutoRefresh } from '@/components/site/AutoRefresh';
import { XmasBackdrop } from '@/components/site/xmas/XmasBackdrop';
import { XmasTicket } from '@/components/site/xmas/XmasTicket';

export const metadata: Metadata = {
  title: 'Christmas Raffle',
  description:
    'Every $500 wagered under code MATTYSPINS on this month’s leaderboard is a numbered ticket. One winner is drawn on Christmas Day for a $100 bonus buy.',
};

export const dynamic = 'force-dynamic';

/** Past this many, a holder's tickets switch to the compact stub. */
const FULL_TICKETS = 24;
/** And past this many, the rest are listed as ranges rather than drawn. */
const DRAWN_TICKETS = 400;

/** Bulbs on the string of lights across the top of the hero. */
const BULBS = 28;

export default async function ChristmasPage() {
  const [raffle, user] = await Promise.all([featuredXmasRaffle(), currentUser()]);

  if (!raffle) {
    return (
      <>
        <XmasBackdrop />
        <section className="xh">
          <Lights />
          <span className="eyebrow xh-eyebrow">MattySpins · Christmas</span>
          <h1 className="xh-title">
            The Christmas <em>Raffle</em>
          </h1>
          <p className="xh-sub">The raffle opens soon. Keep an eye on stream and Discord for the announcement.</p>
        </section>
      </>
    );
  }

  const [winners, mine] = await Promise.all([
    winnersOf(raffle.id),
    user ? ticketsForUser(raffle, user.id) : Promise.resolve(null),
  ]);

  const drawing = raffle.status === 'closed';
  const drawLabel = raffle.drawAt ? `Drawn ${dateShort(raffle.drawAt)}` : 'Drawn on Christmas Day';
  const countdownTo = raffle.drawAt && new Date(raffle.drawAt).getTime() > Date.now() ? raffle.drawAt : null;

  return (
    <>
      <XmasBackdrop />
      {/* While the draw is on, the page keeps up with it for anyone watching. */}
      {drawing ? <AutoRefresh seconds={6} /> : null}

      <section className="xh">
        <Lights />
        <span className="eyebrow xh-eyebrow">MattySpins · Christmas {new Date(raffle.createdAt).getUTCFullYear()}</span>
        <h1 className="xh-title">
          <Title text={raffle.title} />
        </h1>
        <p className="xh-sub">
          Every <b>{money(raffle.ticketWager)}</b> you wager under code <b>MATTYSPINS</b>{' '}
          {raffle.countsFromMidPeriod ? (
            <>
              from <b>{countsFromLabel(raffle)}</b> on
            </>
          ) : (
            <>on the {periodLabel(raffle.periodStartsAt, raffle.periodEndsAt)} leaderboard</>
          )}{' '}
          is a numbered ticket. One winner is
          drawn {raffle.drawAt ? `on ${dateShort(raffle.drawAt)}` : 'on Christmas Day'}.
        </p>

        <div className="xh-status">
          <StatusPill raffle={raffle} />
          {countdownTo && raffle.status === 'open' ? (
            <div className="xh-count">
              <span className="xh-count-l">Draw in</span>
              <Countdown to={countdownTo} />
            </div>
          ) : null}
        </div>

        <Prizes raffle={raffle} winners={winners} />

        <div className="xh-stats">
          <div>
            <span className="xs-v">{raffle.ticketCount.toLocaleString('en-US')}</span>
            <span className="xs-l">Tickets issued</span>
          </div>
          <div>
            <span className="xs-v">{raffle.holderCount.toLocaleString('en-US')}</span>
            <span className="xs-l">Players holding tickets</span>
          </div>
          <div>
            <span className="xs-v">{money(raffle.ticketWager)}</span>
            <span className="xs-l">Wagered per ticket</span>
          </div>
          <div>
            <span className="xs-v">{raffle.syncedAt ? relativeTime(raffle.syncedAt) : '—'}</span>
            <span className="xs-l">{raffle.status === 'open' ? 'Last ticket update' : 'Tickets closed'}</span>
          </div>
        </div>
      </section>

      {winners.length > 0 ? <WinnersBoard raffle={raffle} winners={winners} drawing={drawing} /> : null}

      <section className="xsec">
        <div className="sec-head">
          <div>
            <span className="eyebrow">Your stocking</span>
            <h2>Your tickets</h2>
          </div>
        </div>
        <YourTickets raffle={raffle} mine={mine} signedIn={Boolean(user)} drawLabel={drawLabel} winners={winners} />
      </section>

      <section className="xsec">
        <div className="sec-head">
          <div>
            <span className="eyebrow">The rules</span>
            <h2>How it works</h2>
          </div>
        </div>
        <ol className="xhow">
          <li>
            <b>Wager under MATTYSPINS.</b> Every {money(raffle.ticketWager)}{' '}
            {raffle.countsFromMidPeriod
              ? `wagered from ${countsFromLabel(raffle)} on`
              : `on the ${periodLabel(raffle.periodStartsAt, raffle.periodEndsAt)} leaderboard`}{' '}
            earns one ticket: $
            {(raffle.ticketWager * 4).toLocaleString('en-US')} is four tickets. Tickets are issued automatically every few
            minutes, straight from Razed.
          </li>
          <li>
            <b>Every ticket has its own number.</b> No two tickets share a number, and a number never changes once it is
            yours. Link your Razed account on your profile to see yours here.
          </li>
          <li>
            <b>Have at least {money(MIN_WIN_WAGER)} wagered.</b> To win, you need at least {money(MIN_WIN_WAGER)} wagered
            under MATTYSPINS {raffle.countsFromMidPeriod ? `since ${countsFromLabel(raffle)}` : 'on the current leaderboard'}. The winner&rsquo;s wager is checked live on stream, and if it is
            under {money(MIN_WIN_WAGER)}, another number is drawn.
          </li>
          <li>
            <b>One winner on Christmas Day.</b> Tickets close before the draw, so the range is fixed. Then a number is
            picked at random, and whoever holds it wins {raffle.prizes[0] ? `the ${raffle.prizes[0]}` : 'the prize'}.
          </li>
        </ol>
      </section>
    </>
  );
}

/* -------------------------------------------------------------------------- */

function Lights() {
  return (
    <div className="xlights" aria-hidden>
      <svg className="xlights-wire" viewBox="0 0 1000 40" preserveAspectRatio="none">
        <path d="M0 6 Q 62.5 34 125 6 T 250 6 T 375 6 T 500 6 T 625 6 T 750 6 T 875 6 T 1000 6" />
      </svg>
      {Array.from({ length: BULBS }, (_, i) => {
        // Bulbs hang on the wire: the same curve, sampled.
        const t = (i + 0.5) / BULBS;
        const sag = Math.abs(Math.sin(t * Math.PI * 8)) * 28;
        return (
          <i
            key={i}
            className={`b${i % 4}`}
            style={{ left: `${t * 100}%`, top: `${6 + sag}px`, animationDelay: `${(i * 0.37) % 2.4}s` }}
          />
        );
      })}
    </div>
  );
}

/** The title, its last word set in the script accent. */
function Title({ text }: { text: string }) {
  const cut = text.lastIndexOf(' ');
  if (cut < 0) return <em>{text}</em>;
  return (
    <>
      {text.slice(0, cut)} <em>{text.slice(cut + 1)}</em>
    </>
  );
}

function StatusPill({ raffle }: { raffle: XmasRaffle }) {
  if (raffle.status === 'open') return <span className="xpill live">Tickets issuing now</span>;
  if (raffle.status === 'closed') return <span className="xpill draw">Tickets closed · the draw is on</span>;
  return <span className="xpill done">Drawn {raffle.finishedAt ? dateShort(raffle.finishedAt) : ''}</span>;
}

function Prizes({ raffle, winners }: { raffle: XmasRaffle; winners: Winner[] }) {
  // 2nd, 1st, 3rd is the podium order; with one winner it is just 1st.
  const order = PLACES.length === 1 ? PLACES : ([2, 1, 3] as const).filter((p) => (PLACES as readonly number[]).includes(p));
  return (
    <div className={`xprizes${order.length === 1 ? ' one' : ''}`}>
      {order.map((place) => {
        const won = winners.find((w) => w.place === place);
        return (
          <div key={place} className={`xprize p${place}${won ? ' won' : ''}`}>
            <span className="xp-place">{ordinal(place)}</span>
            <span className="xp-prize">{raffle.prizes[place - 1]}</span>
            {raffle.prizeNotes[place - 1] ? <span className="xp-note">{raffle.prizeNotes[place - 1]}</span> : null}
            <span className="xp-who">
              {won ? (
                <>
                  #{won.ticketNumber} · {maskUsername(won.member?.username || won.razedUsername)}
                </>
              ) : (
                'To be drawn'
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function WinnersBoard({ raffle, winners, drawing }: { raffle: XmasRaffle; winners: Winner[]; drawing: boolean }) {
  return (
    <section className="xsec">
      <div className="sec-head">
        <div>
          <span className="eyebrow">{drawing ? 'Live from the draw' : 'Merry Christmas'}</span>
          <h2>The winning tickets</h2>
        </div>
      </div>
      <div className={`xwinners${PLACES.length === 1 ? ' one' : ''}`}>
        {PLACES.map((place) => {
          const won = winners.find((w) => w.place === place);
          return (
            <div key={place} className="xwin">
              {won ? (
                <>
                  <XmasTicket
                    number={won.ticketNumber}
                    title={raffle.prizes[place - 1]}
                    winning
                    place={ordinal(place)}
                  />
                  <div className="xwin-who">
                    <b>{maskUsername(won.member?.username || won.razedUsername)}</b>
                    <span>
                      won with 1 of their {won.tickets} ticket{won.tickets === 1 ? '' : 's'}
                    </span>
                  </div>
                </>
              ) : (
                <div className="xwin-empty">
                  <span>{ordinal(place)}</span>
                  {drawing ? 'Being drawn…' : 'Not drawn'}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function YourTickets({
  raffle,
  mine,
  signedIn,
  drawLabel,
  winners,
}: {
  raffle: XmasRaffle;
  mine: MyTickets | null;
  signedIn: boolean;
  drawLabel: string;
  winners: Winner[];
}) {
  if (!signedIn || !mine) {
    return (
      <div className="xempty">
        <p>Sign in to see your tickets and their numbers.</p>
        <Link className="btn pri discord" href="/api/auth/signin?callbackUrl=/christmas">
          Sign in with Discord
        </Link>
      </div>
    );
  }
  if (mine.state === 'no-link') {
    return (
      <div className="xempty">
        <p>
          Tickets are earned by your Razed wagering. Link your Razed account on your profile so we know which tickets are
          yours. Any you have already earned will be waiting.
        </p>
        <Link className="btn pri" href="/profile">
          Link Razed on your profile
        </Link>
      </div>
    );
  }
  if (mine.state === 'link-pending') {
    return (
      <div className="xempty">
        <p>
          Your link to <b>{mine.username}</b> is waiting on a mod. Once it is approved your tickets show up here. Any you
          earn in the meantime are already being issued to that name.
        </p>
      </div>
    );
  }

  const count = mine.numbers.length;
  const compact = count > FULL_TICKETS;
  const shown = mine.numbers.slice(0, DRAWN_TICKETS);
  const winningNumbers = new Map(winners.map((w) => [w.ticketNumber, ordinal(w.place)]));
  const issuing = raffle.status === 'open';

  return (
    <>
      <div className="xmine">
        <div className="xm-count">
          <span className="xm-v">{count.toLocaleString('en-US')}</span>
          <span className="xm-l">ticket{count === 1 ? '' : 's'} for {mine.username}</span>
        </div>
        <div className="xm-meta">
          <span>
            Wagered {raffle.countsFromMidPeriod ? `since ${countsFromLabel(raffle)}` : 'this board'}:{' '}
            <b>{money(mine.wagered)}</b>
          </span>
          {issuing ? (
            <>
              <span>
                Next ticket in <b>{money(mine.toNext)}</b>
              </span>
              <div
                className="xm-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(((raffle.ticketWager - mine.toNext) / raffle.ticketWager) * 100)}
              >
                <i style={{ width: `${((raffle.ticketWager - mine.toNext) / raffle.ticketWager) * 100}%` }} />
              </div>
            </>
          ) : (
            <span>Tickets are closed. Good luck!</span>
          )}
        </div>
      </div>

      {count === 0 ? (
        <div className="xempty">
          <p>
            No tickets yet. Your first arrives at {money(raffle.ticketWager)} wagered under MATTYSPINS on this board
            {issuing ? ', within a few minutes of Razed reporting it' : ''}.
          </p>
        </div>
      ) : (
        <>
          {count > 1 ? <p className="xranges">Your numbers: {rangeLabel(toRanges(mine.numbers))}</p> : null}
          <div className={`xtickets${compact ? ' compact' : ''}`}>
            {shown.map((n, i) => (
              <XmasTicket
                key={n}
                number={n}
                title={raffle.title}
                drawLabel={drawLabel}
                compact={compact}
                winning={winningNumbers.has(n)}
                place={winningNumbers.get(n)}
                delay={Math.min(i, 30) * 0.035}
              />
            ))}
          </div>
          {count > shown.length ? (
            <p className="xranges">
              …and {(count - shown.length).toLocaleString('en-US')} more, all listed in your numbers above.
            </p>
          ) : null}
        </>
      )}
    </>
  );
}
