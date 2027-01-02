import Link from 'next/link';
import { CHAT_TIMEZONE } from '@/lib/chat-score';
import { coins, mult } from '@/lib/format';
import { CHICKEN_LABELS, GAME_NAMES, chickenLevel } from '@/lib/games';
import type { BetPage, GameProfit, MemberActivity } from '@/lib/store/member-detail';
import type { GameSlug } from '@/lib/types';

/** Profit with its sign, and the class that colours it. Nothing for an even score. */
export const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${coins(Math.abs(n))}`;
export const tone = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : undefined);

const nameOf = (game: string) => GAME_NAMES[game as GameSlug] ?? game;

const SPANS = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'all', label: 'All time' },
] as const;

/** Stream time, like the day, week and month the figures are cut by. */
const when = new Intl.DateTimeFormat('en-GB', {
  timeZone: CHAT_TIMEZONE,
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

/**
 * One player's gambling in full: what they are up or down today, this week,
 * this month and all time, the same on each game, then every bet they made.
 */
export function GamesHistory({
  userId,
  activity,
  bets,
}: {
  userId: number;
  activity: MemberActivity;
  bets: BetPage;
}) {
  const { games, gamesByGame, openRounds } = activity;
  const href = (game: string | null, page = 1) => {
    const query = new URLSearchParams({ tab: 'games' });
    if (game) query.set('game', game);
    if (page > 1) query.set('bets', String(page));
    return `/admin/users/${userId}?${query}`;
  };

  return (
    <section className="pl" aria-label="Games history">
      <dl className="pl-spans">
        {SPANS.map(({ key, label }) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd className={tone(games[key].net)}>
              {signed(games[key].net)} <small>MC</small>
            </dd>
            <dd className="pl-sub">
              {games[key].rounds === 0
                ? 'No bets'
                : `${coins(games[key].rounds)} ${games[key].rounds === 1 ? 'bet' : 'bets'}, ${coins(games[key].staked)} MC staked`}
            </dd>
          </div>
        ))}
      </dl>
      <p className="pl-note">
        Plus means the player is up, minus means they are down. Days start at midnight UK time and weeks on Monday.
      </p>

      {openRounds.length > 0 ? (
        <p className="pl-open">
          Still playing:{' '}
          {openRounds.map((o) => `${nameOf(o.game)} (${coins(o.staked)} MC staked)`).join(', ')}. Counted once the
          round ends.
        </p>
      ) : null}

      {gamesByGame.length > 0 ? (
        <>
          <h3>Each game</h3>
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th>Game</th>
                  {SPANS.map(({ key, label }) => <th key={key}>{label}</th>)}
                  <th>Bets</th>
                  <th>Staked</th>
                  <th>Biggest payout</th>
                </tr>
              </thead>
              <tbody>
                {gamesByGame.map((row) => (
                  <tr key={row.game}>
                    <td><b>{nameOf(row.game)}</b></td>
                    {SPANS.map(({ key }) => <ProfitCell key={key} of={row[key]} />)}
                    <td>{coins(row.all.rounds)}</td>
                    <td>{coins(row.all.staked)}</td>
                    <td>{coins(row.biggestWin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3>All bets</h3>
          <nav className="pl-pick" aria-label="Show bets on">
            <Link href={href(null)} scroll={false} aria-current={bets.game === null ? 'true' : undefined}>
              All games
            </Link>
            {gamesByGame.map((row) => (
              <Link
                key={row.game}
                href={href(row.game)}
                scroll={false}
                aria-current={bets.game === row.game ? 'true' : undefined}
              >
                {nameOf(row.game)}
              </Link>
            ))}
          </nav>
          {bets.bets.length > 0 ? (
            <div className="tw">
              <table className="pl-bets">
                <thead>
                  <tr>
                    <th>Game</th>
                    <th>Bet</th>
                    <th>Multiplier</th>
                    <th>Payout</th>
                    <th>Up or down</th>
                    <th>Nonce</th>
                    <th>UK time</th>
                  </tr>
                </thead>
                <tbody>
                  {bets.bets.map((bet) => {
                    const detail = detailOf(bet.game, bet.outcome);
                    return (
                      <tr key={bet.id}>
                        <td>
                          <b>{nameOf(bet.game)}</b>
                          {detail ? <small>{detail}</small> : null}
                        </td>
                        <td>{coins(bet.bet)}</td>
                        <td>{mult(bet.multiplier)}</td>
                        <td>{coins(bet.payout)}</td>
                        <td className={tone(bet.payout - bet.bet)}><b>{signed(bet.payout - bet.bet)}</b></td>
                        <td className="muted">{bet.nonce}</td>
                        <td className="muted">{when.format(new Date(bet.createdAt))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="emptyq">No bets to show.</div>
          )}
          {bets.pages > 1 ? (
            <div className="pl-pager">
              {bets.page > 1 ? (
                <Link className="btn sm" href={href(bets.game, bets.page - 1)} scroll={false}>← Newer</Link>
              ) : null}
              <span>
                Page {coins(bets.page)} of {coins(bets.pages)}, {coins(bets.total)} bets
              </span>
              {bets.page < bets.pages ? (
                <Link className="btn sm" href={href(bets.game, bets.page + 1)} scroll={false}>Older →</Link>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/** A dash where they did not play, so it never reads as breaking even. */
function ProfitCell({ of }: { of: GameProfit }) {
  if (of.rounds === 0) return <td className="muted">–</td>;
  return <td className={tone(of.net)}><b>{signed(of.net)}</b></td>;
}

/** What they chose, from the round as it was stored. Old or odd rows say nothing. */
function detailOf(game: string, outcome: unknown): string | null {
  const o = (outcome ?? {}) as Record<string, unknown>;
  const size = (value: unknown) => (Array.isArray(value) ? value.length : 0);
  const word = (value: unknown) => (typeof value === 'string' ? value : '');
  switch (game) {
    case 'mines':
      return size(o.traps) ? `${size(o.traps)} ${size(o.traps) === 1 ? 'mine' : 'mines'}` : null;
    case 'chicken':
      return size(o.traps) ? CHICKEN_LABELS[chickenLevel(size(o.traps))] : null;
    case 'keno':
      return size(o.picks) ? `${size(o.hits)} of ${size(o.picks)} hit, ${word(o.risk)} risk` : null;
    case 'dice':
      return typeof o.target === 'number' ? `${word(o.direction)} ${o.target}, rolled ${o.roll}` : null;
    case 'limbo':
      return typeof o.target === 'number' ? `target ${o.target}×, got ${o.result}×` : null;
    case 'wheel':
      return word(o.risk) ? `${word(o.risk)} risk` : null;
    case 'baccarat':
      return o.result === 'tie' ? 'tie' : word(o.result) ? `${word(o.result)} won` : null;
    default:
      return null;
  }
}
