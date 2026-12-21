import 'server-only';
import { fetchRazedLeaderboard, type RazedResult, type RazedRow } from '@/lib/razed';
import { linkFor } from './razed-links';
import { prizeForRank, type StoredPeriod } from './periods';

/**
 * Where the signed-in member stands on the current wager race.
 *
 * Only an *approved* Razed link counts. A pending one is just a claim on a
 * username, and showing its standing would let anyone look up a stranger's
 * place and wager by typing their name.
 *
 * The result carries the member's own Razed name so the card can say who they
 * are playing as. It is only ever built for the member it belongs to, on a page
 * that is rendered per request.
 */

/** How far down the board we read to find someone outside the first page. */
const BOARD_DEPTH = 1000;

export type RacePosition =
  | { state: 'signed-out' }
  | { state: 'no-link' }
  | { state: 'pending' }
  | { state: 'unavailable' }
  | { state: 'not-on-board'; username: string }
  | {
      state: 'ranked';
      username: string;
      rank: number;
      wagered: number;
      /** Prize if the board locked now; 0 outside the paid places. */
      prize: number;
      /** The rank directly above and how far behind it the member is. Null when leading. */
      chasing: { rank: number; gap: number } | null;
      /** How far ahead of the next player the leader is. Only set at rank 1. */
      leadBy: number | null;
      /** What it takes to reach the last paid place, when outside the prizes. */
      toPrizes: { rank: number; gap: number } | null;
    };

const cents = (n: number) => Math.round(n * 100) / 100;

export async function racePosition(input: {
  userId: number | null;
  period: StoredPeriod | null;
  /** The feed the page already read, so the common case asks Razed nothing more. */
  feed: RazedResult | null;
}): Promise<RacePosition | null> {
  const { userId, period, feed } = input;
  // No race, or no board to place anyone on: the page already says why.
  if (!period || !feed?.ok) return null;
  if (userId == null) return { state: 'signed-out' };

  const link = await linkFor(userId);
  if (!link || link.status === 'rejected') return { state: 'no-link' };
  if (link.status !== 'approved') return { state: 'pending' };

  const name = link.username.toLowerCase();
  const find = (rows: RazedRow[]) => rows.find((r) => r.username.toLowerCase() === name);

  let rows = feed.rows;
  let mine = find(rows);

  // The page reads only the first hundred. Someone further down is still on
  // the board, so read deeper rather than tell them they are not.
  if (!mine && feed.truncated) {
    const deep = await fetchRazedLeaderboard({
      from: period.startsAt.slice(0, 10),
      to: period.endsAt.slice(0, 10),
      top: BOARD_DEPTH,
    });
    if (!deep.ok) return { state: 'unavailable' };
    rows = deep.rows;
    mine = find(rows);
  }

  if (!mine) return { state: 'not-on-board', username: link.username };

  const byRank = (rank: number) => rows.find((r) => r.rank === rank);
  const above = mine.rank > 1 ? byRank(mine.rank - 1) : undefined;
  const below = byRank(mine.rank + 1);

  const prize = prizeForRank(period.tiers, mine.rank);
  const lastPaid = Math.max(0, ...period.tiers.map((t) => t.rankTo));
  const lastPaidRow = !prize && lastPaid > 0 ? byRank(lastPaid) : undefined;

  return {
    state: 'ranked',
    username: link.username,
    rank: mine.rank,
    wagered: mine.wagered,
    prize,
    chasing: above ? { rank: above.rank, gap: cents(above.wagered - mine.wagered) } : null,
    leadBy: mine.rank === 1 && below ? cents(mine.wagered - below.wagered) : null,
    toPrizes: lastPaidRow
      ? { rank: lastPaidRow.rank, gap: cents(lastPaidRow.wagered - mine.wagered) }
      : null,
  };
}
