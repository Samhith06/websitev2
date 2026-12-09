import 'server-only';
import { one, rows, tx, write } from '@/lib/db';
import { fetchRazedLeaderboard } from '@/lib/razed';
import { periodById } from './periods';
import { linkFor } from './razed-links';

/**
 * The Christmas raffle. The rules are written out in
 * db/migrations/028_christmas_raffle.sql; this file is their only enforcer.
 *
 * Two promises shape it:
 *
 *   • **A ticket number is unique and permanent.** Numbers are handed out in
 *     one transaction that holds the raffle row locked, starting after the
 *     highest number already issued, and (raffle, number) is the primary key.
 *     Nothing renumbers, so the "#214" a viewer saw on their ticket is the
 *     #214 the admin reads out on Christmas Day.
 *
 *   • **The winner is whoever holds the number the admin enters.** No picking
 *     on the server: the admin chooses the number at random, and this only
 *     looks up who holds it.
 */

/**
 * One winner. The tables still allow 1st–3rd (migration 028), so going back to
 * a podium is this line and the prize form, not a migration.
 */
export const PLACES = [1] as const;
export type Place = (typeof PLACES)[number];

/**
 * The least a winner must have wagered on the raffle's board. Stated in the
 * rules and shown to staff at the draw; the streamer checks it on stream and
 * repicks if it falls short, so nothing here refuses a ticket over it.
 */
export const MIN_WIN_WAGER = 5000;

/** How far down the period's board is read. Matches the wager gate. */
const BOARD_DEPTH = 1000;

export type XmasStatus = 'open' | 'closed' | 'drawn' | 'cancelled';

export class XmasRaffleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XmasRaffleError';
  }
}

export type XmasRaffle = {
  id: number;
  title: string;
  periodId: number;
  periodStartsAt: string;
  periodEndsAt: string;
  /**
   * When wagering starts to count for tickets: the period's start, unless the
   * raffle was restarted part-way (migration 030).
   */
  countsFrom: string;
  /** Whether countsFrom is later than the period's start. */
  countsFromMidPeriod: boolean;
  ticketWager: number;
  /** Index 0 is 1st place. Always three long. */
  prizes: string[];
  /** A line under each prize ('' for none). Always three long. */
  prizeNotes: string[];
  status: XmasStatus;
  drawAt: string | null;
  syncedAt: string | null;
  createdAt: string;
  closedAt: string | null;
  finishedAt: string | null;
  ticketCount: number;
  holderCount: number;
};

type RaffleRow = {
  id: string;
  title: string;
  period_id: string;
  starts_at: Date;
  ends_at: Date;
  counts_from: Date;
  ticket_wager: string;
  prizes: string[];
  prize_notes: string[] | null;
  status: XmasStatus;
  draw_at: Date | null;
  synced_at: Date | null;
  created_at: Date;
  closed_at: Date | null;
  finished_at: Date | null;
  ticket_count: string;
  holder_count: string;
};

const RAFFLE_SELECT = `
  SELECT r.id::text, r.title, r.period_id::text, p.starts_at, p.ends_at,
         GREATEST(COALESCE(r.counts_from, p.starts_at), p.starts_at) AS counts_from, r.ticket_wager::text,
         r.prizes, r.prize_notes, r.status, r.draw_at, r.synced_at, r.created_at, r.closed_at, r.finished_at,
         (SELECT COUNT(*) FROM xmas_raffle_tickets t WHERE t.raffle_id = r.id)::text AS ticket_count,
         (SELECT COUNT(DISTINCT t.razed_key) FROM xmas_raffle_tickets t WHERE t.raffle_id = r.id)::text AS holder_count
    FROM xmas_raffles r
    JOIN lb_periods p ON p.id = r.period_id`;

function toRaffle(r: RaffleRow): XmasRaffle {
  const three = (list: string[] | null) => [...(list ?? []), '', '', ''].slice(0, 3);
  return {
    id: Number(r.id),
    title: r.title,
    periodId: Number(r.period_id),
    periodStartsAt: r.starts_at.toISOString(),
    periodEndsAt: r.ends_at.toISOString(),
    countsFrom: r.counts_from.toISOString(),
    countsFromMidPeriod: r.counts_from.getTime() > r.starts_at.getTime(),
    ticketWager: Number(r.ticket_wager),
    prizes: three(r.prizes),
    prizeNotes: three(r.prize_notes),
    status: r.status,
    drawAt: r.draw_at?.toISOString() ?? null,
    syncedAt: r.synced_at?.toISOString() ?? null,
    createdAt: r.created_at.toISOString(),
    closedAt: r.closed_at?.toISOString() ?? null,
    finishedAt: r.finished_at?.toISOString() ?? null,
    ticketCount: Number(r.ticket_count),
    holderCount: Number(r.holder_count),
  };
}

/** The raffle issuing tickets or being drawn, if there is one. */
export async function liveXmasRaffle(): Promise<XmasRaffle | null> {
  const row = await one<RaffleRow>(`${RAFFLE_SELECT} WHERE r.status IN ('open', 'closed') LIMIT 1`);
  return row ? toRaffle(row) : null;
}

/** The live raffle, or else the latest drawn one, for the public page. */
export async function featuredXmasRaffle(): Promise<XmasRaffle | null> {
  const row = await one<RaffleRow>(
    `${RAFFLE_SELECT}
      WHERE r.status <> 'cancelled'
      ORDER BY (r.status IN ('open', 'closed')) DESC, r.created_at DESC
      LIMIT 1`,
  );
  return row ? toRaffle(row) : null;
}

export async function recentXmasRaffles(limit = 10): Promise<XmasRaffle[]> {
  const found = await rows<RaffleRow>(`${RAFFLE_SELECT} ORDER BY r.created_at DESC LIMIT $1`, [limit]);
  return found.map(toRaffle);
}

/** Whether the nav should carry the raffle: while it runs, and for a week after the draw. */
export async function xmasRaffleInNav(): Promise<boolean> {
  try {
    const row = await one<{ shown: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM xmas_raffles
          WHERE status IN ('open', 'closed')
             OR (status = 'drawn' AND finished_at > now() - interval '7 days')
       ) AS shown`,
    );
    return row?.shown ?? false;
  } catch {
    // The table arrives with migration 028; a nav must never fail over it.
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/* Issuing tickets                                                            */
/* -------------------------------------------------------------------------- */

export type SyncResult =
  | { ok: true; issued: number; holders: number; total: number }
  | { ok: false; error: string };

/**
 * Read the period's board from Razed, from the raffle's countsFrom, and issue
 * every ticket now owed.
 *
 * New numbers go to the biggest wagerers first within one sync, then by name,
 * so a sync is reproducible from the board it read. Tickets are never taken
 * back: if Razed restates a figure downwards, a ticket already issued stays.
 */
export async function syncXmasTickets(raffleId?: number): Promise<SyncResult> {
  const raffle = raffleId ? await raffleByIdOrNull(raffleId) : await liveXmasRaffle();
  if (!raffle) return { ok: false, error: 'There is no Christmas raffle running.' };
  if (raffle.status !== 'open') return { ok: false, error: 'Tickets are closed for this raffle.' };

  const feed = await fetchRazedLeaderboard({
    from: raffle.countsFrom.slice(0, 10),
    to: raffle.periodEndsAt.slice(0, 10),
    top: BOARD_DEPTH,
    revalidate: 0,
  });
  if (!feed.ok) return { ok: false, error: `Razed did not answer: ${feed.detail}` };

  const board = feed.rows
    .map((r) => ({ key: r.username.toLowerCase(), username: r.username, wagered: r.wagered }))
    .filter((r) => r.key.length > 0);

  return tx(async (client) => {
    const { rows: locked } = await client.query<{ status: XmasStatus }>(
      'SELECT status FROM xmas_raffles WHERE id = $1 FOR UPDATE',
      [raffle.id],
    );
    if (locked[0]?.status !== 'open') return { ok: false as const, error: 'Tickets are closed for this raffle.' };

    const { rows: held } = await client.query<{ razed_key: string; n: string }>(
      'SELECT razed_key, COUNT(*)::text AS n FROM xmas_raffle_tickets WHERE raffle_id = $1 GROUP BY razed_key',
      [raffle.id],
    );
    const holding = new Map(held.map((h) => [h.razed_key, Number(h.n)]));
    const { rows: top } = await client.query<{ max: number | null }>(
      'SELECT MAX(number) AS max FROM xmas_raffle_tickets WHERE raffle_id = $1',
      [raffle.id],
    );
    let next = (top[0]?.max ?? 0) + 1;

    // Biggest first, then by name: the order numbers are handed out in.
    const ordered = [...board].sort((a, b) => b.wagered - a.wagered || a.key.localeCompare(b.key));

    const numbers: number[] = [];
    const keys: string[] = [];
    const names: string[] = [];
    for (const row of ordered) {
      const owed = Math.floor(row.wagered / raffle.ticketWager) - (holding.get(row.key) ?? 0);
      for (let i = 0; i < owed; i++) {
        numbers.push(next++);
        keys.push(row.key);
        names.push(row.username);
      }
    }

    if (numbers.length > 0) {
      await client.query(
        `INSERT INTO xmas_raffle_tickets (raffle_id, number, razed_key, razed_username)
         SELECT $1, n, k, u FROM unnest($2::int[], $3::text[], $4::text[]) AS x(n, k, u)`,
        [raffle.id, numbers, keys, names],
      );
    }

    if (board.length > 0) {
      await client.query(
        `INSERT INTO xmas_raffle_wagers (raffle_id, razed_key, razed_username, wagered, updated_at)
         SELECT $1, k, u, w, now() FROM unnest($2::text[], $3::text[], $4::numeric[]) AS x(k, u, w)
         ON CONFLICT (raffle_id, razed_key)
         DO UPDATE SET razed_username = EXCLUDED.razed_username, wagered = EXCLUDED.wagered, updated_at = now()`,
        [raffle.id, board.map((r) => r.key), board.map((r) => r.username), board.map((r) => r.wagered)],
      );
    }

    await client.query('UPDATE xmas_raffles SET synced_at = now() WHERE id = $1', [raffle.id]);

    const holders = new Set([...holding.keys(), ...keys]).size;
    return { ok: true as const, issued: numbers.length, holders, total: next - 1 };
  });
}

async function raffleByIdOrNull(id: number): Promise<XmasRaffle | null> {
  const row = await one<RaffleRow>(`${RAFFLE_SELECT} WHERE r.id = $1`, [id]);
  return row ? toRaffle(row) : null;
}

/* -------------------------------------------------------------------------- */
/* Reading tickets                                                            */
/* -------------------------------------------------------------------------- */

/** "9 Dec": the day a raffle started counting, for its copy. */
export function countsFromLabel(raffle: XmasRaffle): string {
  return new Date(raffle.countsFrom).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
}

/** Ticket numbers folded into runs: [1,2,3,7] → [[1,3],[7,7]]. */
export function toRanges(numbers: number[]): Array<[number, number]> {
  const sorted = [...numbers].sort((a, b) => a - b);
  const out: Array<[number, number]> = [];
  for (const n of sorted) {
    const last = out[out.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out;
}

export function rangeLabel(ranges: Array<[number, number]>): string {
  return ranges.map(([a, b]) => (a === b ? `#${a}` : `#${a}–#${b}`)).join(', ');
}

export type MyTickets =
  | { state: 'no-link' }
  | { state: 'link-pending'; username: string }
  | {
      state: 'linked';
      username: string;
      numbers: number[];
      wagered: number;
      /** Dollars to the next ticket, from the last sync. */
      toNext: number;
    };

/** A member's tickets, found through their approved Razed link. */
export async function ticketsForUser(raffle: XmasRaffle, userId: number): Promise<MyTickets> {
  const link = await linkFor(userId);
  if (!link || link.status === 'rejected') return { state: 'no-link' };
  if (link.status !== 'approved') return { state: 'link-pending', username: link.username };

  const key = link.username.toLowerCase();
  const [found, wager] = await Promise.all([
    rows<{ number: number }>(
      'SELECT number FROM xmas_raffle_tickets WHERE raffle_id = $1 AND razed_key = $2 ORDER BY number',
      [raffle.id, key],
    ),
    one<{ wagered: string }>(
      'SELECT wagered::text FROM xmas_raffle_wagers WHERE raffle_id = $1 AND razed_key = $2',
      [raffle.id, key],
    ),
  ]);
  const wagered = Number(wager?.wagered ?? 0);
  const step = raffle.ticketWager;
  const toNext = Math.ceil((step - (wagered % step)) * 100) / 100;
  return { state: 'linked', username: link.username, numbers: found.map((r) => r.number), wagered, toNext };
}

export type Holder = {
  razedUsername: string;
  /** The site member whose approved link is this name, if any. */
  member: { userId: number; username: string } | null;
  wagered: number;
  tickets: number;
  ranges: Array<[number, number]>;
};

/** Everyone holding tickets, most first. Staff only: the names are not masked. */
export async function holdersOf(raffleId: number): Promise<Holder[]> {
  const found = await rows<{
    razed_key: string;
    razed_username: string;
    wagered: string | null;
    numbers: number[];
    user_id: string | null;
    member_name: string | null;
  }>(
    `SELECT t.razed_key, MAX(t.razed_username) AS razed_username, w.wagered::text,
            array_agg(t.number ORDER BY t.number) AS numbers,
            l.user_id::text, u.discord_username AS member_name
       FROM xmas_raffle_tickets t
       LEFT JOIN xmas_raffle_wagers w ON w.raffle_id = t.raffle_id AND w.razed_key = t.razed_key
       LEFT JOIN razed_links l ON lower(l.username) = t.razed_key AND l.status = 'approved'
       LEFT JOIN users u ON u.id = l.user_id
      WHERE t.raffle_id = $1
      GROUP BY t.razed_key, w.wagered, l.user_id, u.discord_username
      ORDER BY COUNT(*) DESC, t.razed_key`,
    [raffleId],
  );
  return found.map((r) => ({
    razedUsername: r.razed_username,
    member: r.user_id ? { userId: Number(r.user_id), username: r.member_name ?? '' } : null,
    wagered: Number(r.wagered ?? 0),
    tickets: r.numbers.length,
    ranges: toRanges(r.numbers),
  }));
}

/* -------------------------------------------------------------------------- */
/* Winners                                                                    */
/* -------------------------------------------------------------------------- */

export type Winner = {
  place: Place;
  ticketNumber: number;
  razedUsername: string;
  /** The holder's ticket count, for "won with 1 of their 12 tickets". */
  tickets: number;
  /** Their wager on the raffle's board at the last sync, for the on-stream check. */
  wagered: number;
  member: { userId: number; username: string } | null;
  drawnBy: string;
  drawnAt: string;
};

export async function winnersOf(raffleId: number): Promise<Winner[]> {
  const found = await rows<{
    place: number;
    ticket_number: number;
    razed_username: string;
    tickets: string;
    wagered: string | null;
    user_id: string | null;
    member_name: string | null;
    drawn_by: string;
    drawn_at: Date;
  }>(
    `SELECT w.place, w.ticket_number, w.razed_username,
            (SELECT COUNT(*) FROM xmas_raffle_tickets t
              WHERE t.raffle_id = w.raffle_id AND t.razed_key = w.razed_key)::text AS tickets,
            (SELECT x.wagered::text FROM xmas_raffle_wagers x
              WHERE x.raffle_id = w.raffle_id AND x.razed_key = w.razed_key) AS wagered,
            l.user_id::text, u.discord_username AS member_name, w.drawn_by, w.drawn_at
       FROM xmas_raffle_winners w
       LEFT JOIN razed_links l ON lower(l.username) = w.razed_key AND l.status = 'approved'
       LEFT JOIN users u ON u.id = l.user_id
      WHERE w.raffle_id = $1
      ORDER BY w.place`,
    [raffleId],
  );
  return found.map((r) => ({
    place: r.place as Place,
    ticketNumber: r.ticket_number,
    razedUsername: r.razed_username,
    tickets: Number(r.tickets),
    wagered: Number(r.wagered ?? 0),
    member: r.user_id ? { userId: Number(r.user_id), username: r.member_name ?? '' } : null,
    drawnBy: r.drawn_by,
    drawnAt: r.drawn_at.toISOString(),
  }));
}

/**
 * Record the ticket the admin picked as the winner of a place.
 *
 * Refused when: the tickets are still open (the range is not fixed yet), the
 * place is already filled, nobody holds that number, or its holder has
 * already won a place (one prize per person: pick another number).
 */
export async function pullWinner(input: {
  raffleId: number;
  place: Place;
  ticketNumber: number;
  by: string;
}): Promise<Winner> {
  await tx(async (client) => {
    const { rows: ev } = await client.query<{ status: XmasStatus }>(
      'SELECT status FROM xmas_raffles WHERE id = $1 FOR UPDATE',
      [input.raffleId],
    );
    const status = ev[0]?.status;
    if (!status) throw new XmasRaffleError('That raffle could not be found.');
    if (status === 'open') throw new XmasRaffleError('Close the tickets before drawing, so the range is fixed.');
    if (status !== 'closed') throw new XmasRaffleError('This raffle has already been drawn.');

    const { rows: taken } = await client.query<{ ticket_number: number }>(
      'SELECT ticket_number FROM xmas_raffle_winners WHERE raffle_id = $1 AND place = $2',
      [input.raffleId, input.place],
    );
    if (taken[0]) {
      throw new XmasRaffleError(`${ordinal(input.place)} place is already ticket #${taken[0].ticket_number}. Repick it first to draw again.`);
    }

    const { rows: ticket } = await client.query<{ razed_key: string; razed_username: string }>(
      'SELECT razed_key, razed_username FROM xmas_raffle_tickets WHERE raffle_id = $1 AND number = $2',
      [input.raffleId, input.ticketNumber],
    );
    const holder = ticket[0];
    if (!holder) {
      const { rows: max } = await client.query<{ max: number | null }>(
        'SELECT MAX(number) AS max FROM xmas_raffle_tickets WHERE raffle_id = $1',
        [input.raffleId],
      );
      throw new XmasRaffleError(`Nobody holds ticket #${input.ticketNumber}. Tickets run from #1 to #${max[0]?.max ?? 0}.`);
    }

    const { rows: already } = await client.query<{ place: number; ticket_number: number }>(
      'SELECT place, ticket_number FROM xmas_raffle_winners WHERE raffle_id = $1 AND razed_key = $2',
      [input.raffleId, holder.razed_key],
    );
    if (already[0]) {
      throw new XmasRaffleError(
        `Ticket #${input.ticketNumber} belongs to ${holder.razed_username}, who already won ${ordinal(already[0].place)} place with #${already[0].ticket_number}. One prize per person: pick another number.`,
      );
    }

    await client.query(
      `INSERT INTO xmas_raffle_winners (raffle_id, place, ticket_number, razed_key, razed_username, drawn_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [input.raffleId, input.place, input.ticketNumber, holder.razed_key, holder.razed_username, input.by],
    );

    const { rows: filled } = await client.query<{ n: string }>(
      'SELECT COUNT(*)::text AS n FROM xmas_raffle_winners WHERE raffle_id = $1',
      [input.raffleId],
    );
    if (Number(filled[0].n) >= PLACES.length) {
      await client.query(`UPDATE xmas_raffles SET status = 'drawn', finished_at = now() WHERE id = $1`, [
        input.raffleId,
      ]);
    }
  });

  const won = (await winnersOf(input.raffleId)).find((w) => w.place === input.place);
  return won!;
}

/**
 * Take a place back so another number can be pulled: for a number entered by
 * mistake, or a winner who fails the on-stream wager check. Reopens a
 * finished draw.
 */
export async function undoWinner(raffleId: number, place: Place): Promise<void> {
  await tx(async (client) => {
    const { rows: ev } = await client.query<{ status: XmasStatus }>(
      'SELECT status FROM xmas_raffles WHERE id = $1 FOR UPDATE',
      [raffleId],
    );
    if (ev[0]?.status !== 'closed' && ev[0]?.status !== 'drawn') {
      throw new XmasRaffleError('There is no draw to undo.');
    }
    const { rowCount } = await client.query('DELETE FROM xmas_raffle_winners WHERE raffle_id = $1 AND place = $2', [
      raffleId,
      place,
    ]);
    if (!rowCount) throw new XmasRaffleError(`${ordinal(place)} place has not been drawn.`);
    if (ev[0].status === 'drawn') {
      await client.query(`UPDATE xmas_raffles SET status = 'closed', finished_at = NULL WHERE id = $1`, [raffleId]);
    }
  });
}

/* -------------------------------------------------------------------------- */
/* Staff                                                                      */
/* -------------------------------------------------------------------------- */

export async function createXmasRaffle(input: {
  title: string;
  periodId: number;
  ticketWager: number;
  prizes: [string, string, string];
  prizeNotes?: [string, string, string];
  drawAt: string | null;
  by: string;
}): Promise<XmasRaffle> {
  if (await liveXmasRaffle()) throw new XmasRaffleError('A Christmas raffle is already running.');
  if (!(await periodById(input.periodId))) throw new XmasRaffleError('That leaderboard period could not be found.');
  try {
    await write(
      `INSERT INTO xmas_raffles (title, period_id, ticket_wager, prizes, prize_notes, draw_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [input.title, input.periodId, input.ticketWager, input.prizes, input.prizeNotes ?? ['', '', ''], input.drawAt, input.by],
    );
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new XmasRaffleError('A Christmas raffle is already running.');
    }
    throw error;
  }
  return (await liveXmasRaffle())!;
}

/** Stop issuing tickets, after one last sync, so the range 1..N is fixed for the draw. */
export async function closeXmasTickets(raffleId: number): Promise<{ total: number; synced: SyncResult }> {
  const synced = await syncXmasTickets(raffleId);
  const done = await write<{ n: string }>(
    `UPDATE xmas_raffles SET status = 'closed', closed_at = now()
      WHERE id = $1 AND status = 'open'
      RETURNING (SELECT COUNT(*) FROM xmas_raffle_tickets WHERE raffle_id = $1)::text AS n`,
    [raffleId],
  );
  if (done.length === 0) throw new XmasRaffleError('Tickets are not open for this raffle.');
  return { total: Number(done[0].n), synced };
}

/** Back to issuing tickets, while nothing has been drawn. */
export async function reopenXmasTickets(raffleId: number): Promise<void> {
  const done = await write(
    `UPDATE xmas_raffles SET status = 'open', closed_at = NULL
      WHERE id = $1 AND status = 'closed'
        AND NOT EXISTS (SELECT 1 FROM xmas_raffle_winners WHERE raffle_id = $1)
      RETURNING id`,
    [raffleId],
  );
  if (done.length === 0) throw new XmasRaffleError('Tickets can only reopen before any winner is drawn.');
}

export async function cancelXmasRaffle(raffleId: number): Promise<void> {
  const done = await write(
    `UPDATE xmas_raffles SET status = 'cancelled', finished_at = now()
      WHERE id = $1 AND status IN ('open', 'closed') RETURNING id`,
    [raffleId],
  );
  if (done.length === 0) throw new XmasRaffleError('That raffle is not running.');
}

export function ordinal(place: number): string {
  return place === 1 ? '1st' : place === 2 ? '2nd' : place === 3 ? '3rd' : `${place}th`;
}
