import type { Metadata } from 'next';
import { CLUBS, clubWins, type ClubWin } from '@/lib/store/hall-of-fame';
import { dateShort, money } from '@/lib/format';
import { LeaderboardTabs } from '@/components/site/LeaderboardTabs';
import { SlotArt } from '@/components/site/SlotArt';

export const metadata: Metadata = {
  title: 'Hall of Fame',
  description: 'The biggest wins on slots viewers called on stream at MattySpins, from 500× up.',
};

export const dynamic = 'force-dynamic';

const times = (n: number) => `${n.toLocaleString('en-GB')}×`;

/** The biggest hits on slots viewers called, sorted into clubs by multiplier. */
export default async function HallOfFamePage() {
  const clubs = await Promise.all(
    CLUBS.map(async (club) => ({ club, wins: await clubWins(club.min, club.max) })),
  );
  const filled = clubs.filter((c) => c.wins.length > 0);
  const unclaimed = clubs.filter((c) => c.wins.length === 0);

  return (
    <div className="lbx">
      <LeaderboardTabs on="fame" />

      <div className="sec-head">
        <div>
          <span className="eyebrow">Hall of Fame</span>
          <h1>The ones chat remembers</h1>
          <div className="sh-sub">The biggest hits on slots viewers called on stream.</div>
        </div>
      </div>

      {filled.map(({ club, wins }) => (
        <section className="sec" key={club.key}>
          <div className="sec-head">
            <div>
              <h2>{club.title}</h2>
              <div className="sh-sub">
                {club.max === null
                  ? `Every win of ${times(club.min)} or more, newest first`
                  : `Every win from ${times(club.min)} up to ${times(club.max)}, newest first`}
              </div>
            </div>
          </div>
          <div className="hof-wins">
            {wins.map((win) => (
              <WinCard key={win.id} win={win} />
            ))}
          </div>
        </section>
      ))}

      {unclaimed.length > 0 ? (
        <div className="emptyq" style={{ marginBottom: 24 }}>
          Still waiting for a first win: {unclaimed.map((c) => c.club.title).join(', ')}. Call a
          slot with !sr in a bonus hunt to get in.
        </div>
      ) : null}
    </div>
  );
}

function WinCard({ win }: { win: ClubWin }) {
  return (
    <article className="hof-win">
      <div className="hof-art">
        {/* Shows the slot's initials if it has no picture, or the picture fails to load. */}
        <SlotArt key={win.imageUrl} src={win.imageUrl} name={win.slotName} lazy />
      </div>
      <div className="hof-wb">
        {/* Rounded down, so a 999.9× win in the 500× club never reads as 1,000×. */}
        <b>{times(Math.floor(win.payout / win.bet + 1e-9))}</b>
        <strong>{win.kickName}</strong>
        <div>{win.slotName}</div>
        {money(win.bet)} bet → {money(win.payout)}
        <br />
        {dateShort(win.wonAt)}
      </div>
    </article>
  );
}
