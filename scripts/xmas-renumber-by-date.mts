/**
 * Renumber the live Christmas raffle's tickets by the day they were earned.
 *
 * The raffle's first sync issued a whole backlog at once (every ticket earned
 * since the period began), which came out as one block per player, biggest
 * wagerer first. This puts that right: it asks Razed for each player's running
 * total at the end of every day of the period so far, works out which day each
 * ticket was earned on, and numbers them in that order: tickets earned on day
 * one get the lowest numbers. Within one day the order cannot be known, so the
 * same rule as a live sync applies there: bigger total first.
 *
 * It only renumbers tickets that already exist. Every player keeps exactly as
 * many tickets as before, and the numbers stay #1..#N with no gaps. Anything
 * the daily totals cannot place (a figure Razed has since restated) goes on
 * the end. It refuses once tickets are closed or anyone has been drawn.
 *
 *   npm run xmas:renumber            # dry run: prints the new order, writes nothing
 *   npm run xmas:renumber -- --apply # writes it
 */
import { pathToFileURL } from 'node:url';
import { one, tx } from '../lib/db';
import { fetchRazedLeaderboard } from '../lib/razed';

type Plan = {
  raffleId: number;
  days: Array<{ day: string; tickets: number }>;
  unplaced: number;
  total: number;
  /** Each holder's lowest number before and after, for the printout. */
  moves: Array<{ username: string; tickets: number; before: number; after: number }>;
};

const DAY_MS = 86_400_000;

function dayList(startIso: string, endIso: string, now = new Date()): string[] {
  const out: string[] = [];
  const last = Math.min(new Date(endIso).getTime(), now.getTime());
  for (let t = Date.parse(startIso.slice(0, 10)); t <= last; t += DAY_MS) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

export async function renumberByDate({ apply }: { apply: boolean }): Promise<Plan> {
  const raffle = await one<{ id: string; ticket_wager: string; starts_at: Date; ends_at: Date }>(
    `SELECT r.id::text, r.ticket_wager::text, p.starts_at, p.ends_at
       FROM xmas_raffles r JOIN lb_periods p ON p.id = r.period_id
      WHERE r.status = 'open'
        AND NOT EXISTS (SELECT 1 FROM xmas_raffle_winners w WHERE w.raffle_id = r.id)
      LIMIT 1`,
  );
  if (!raffle) throw new Error('No raffle is issuing tickets with nobody drawn, so there is nothing to renumber.');
  const raffleId = Number(raffle.id);
  const step = Number(raffle.ticket_wager);
  const from = raffle.starts_at.toISOString().slice(0, 10);

  // Running totals at the end of each day, read before the lock: it is network.
  const days = dayList(raffle.starts_at.toISOString(), raffle.ends_at.toISOString());
  const earnedBy: Array<{ day: string; totals: Map<string, number> }> = [];
  for (const day of days) {
    const feed = await fetchRazedLeaderboard({ from, to: day, top: 1000, revalidate: 0 });
    if (!feed.ok) throw new Error(`Razed did not answer for ${from} → ${day}: ${feed.detail}`);
    earnedBy.push({ day, totals: new Map(feed.rows.map((r) => [r.username.toLowerCase(), r.wagered])) });
  }

  return tx(async (client) => {
    const { rows: locked } = await client.query<{ status: string }>(
      'SELECT status FROM xmas_raffles WHERE id = $1 FOR UPDATE',
      [raffleId],
    );
    if (locked[0]?.status !== 'open') throw new Error('Tickets closed while this was running. Nothing changed.');

    const { rows: held } = await client.query<{ razed_key: string; razed_username: string; n: string; first: number }>(
      `SELECT razed_key, MAX(razed_username) AS razed_username, COUNT(*)::text AS n, MIN(number) AS first
         FROM xmas_raffle_tickets WHERE raffle_id = $1 GROUP BY razed_key`,
      [raffleId],
    );
    const holders = new Map(held.map((h) => [h.razed_key, { username: h.razed_username, count: Number(h.n), first: h.first }]));
    const placed = new Map<string, number>();

    // The new order, one entry per ticket, with the day it was earned.
    const order: Array<{ key: string; day: string | null }> = [];
    const perDay: Plan['days'] = [];
    for (const { day, totals } of earnedBy) {
      const today = [...holders.entries()]
        .map(([key, h]) => {
          const wagered = totals.get(key) ?? 0;
          const due = Math.min(h.count, Math.floor(wagered / step)) - (placed.get(key) ?? 0);
          return { key, wagered, due };
        })
        .filter((x) => x.due > 0)
        .sort((a, b) => b.wagered - a.wagered || a.key.localeCompare(b.key));
      let n = 0;
      for (const x of today) {
        for (let i = 0; i < x.due; i++) order.push({ key: x.key, day });
        placed.set(x.key, (placed.get(x.key) ?? 0) + x.due);
        n += x.due;
      }
      perDay.push({ day, tickets: n });
    }

    // Anything the daily totals could not place goes on the end.
    let unplaced = 0;
    for (const [key, h] of [...holders.entries()].sort((a, b) => b[1].count - a[1].count)) {
      const left = h.count - (placed.get(key) ?? 0);
      for (let i = 0; i < left; i++) order.push({ key, day: null });
      unplaced += left;
    }

    const total = [...holders.values()].reduce((s, h) => s + h.count, 0);
    if (order.length !== total) throw new Error(`Placed ${order.length} tickets but ${total} exist. Nothing changed.`);

    const after = new Map<string, number>();
    order.forEach((o, i) => {
      if (!after.has(o.key)) after.set(o.key, i + 1);
    });
    const moves = [...holders.entries()]
      .map(([key, h]) => ({ username: h.username, tickets: h.count, before: h.first, after: after.get(key)! }))
      .sort((a, b) => a.after - b.after);

    if (apply) {
      // Rewritten whole: a permutation in place would collide with the primary key.
      await client.query('DELETE FROM xmas_raffle_tickets WHERE raffle_id = $1', [raffleId]);
      await client.query(
        `INSERT INTO xmas_raffle_tickets (raffle_id, number, razed_key, razed_username, issued_at)
         SELECT $1, n, k, u, LEAST(now(), COALESCE((d || ' 23:59:59+00')::timestamptz, now()))
           FROM unnest($2::int[], $3::text[], $4::text[], $5::text[]) AS x(n, k, u, d)`,
        [
          raffleId,
          order.map((_, i) => i + 1),
          order.map((o) => o.key),
          order.map((o) => holders.get(o.key)!.username),
          order.map((o) => o.day),
        ],
      );
      await client.query(
        `INSERT INTO audit_log (admin_name, admin_discord_id, action, target, detail)
         VALUES ('Claude (for the owner)', NULL, 'xmas.renumbered', $1, $2)`,
        [String(raffleId), JSON.stringify({ total, perDay, unplaced })],
      );
    }

    return { raffleId, days: perDay, unplaced, total, moves };
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const apply = process.argv.includes('--apply');
  const plan = await renumberByDate({ apply });
  console.log(`${apply ? 'Renumbered' : 'Dry run for'} raffle ${plan.raffleId}: ${plan.total} tickets.`);
  for (const d of plan.days) if (d.tickets) console.log(`  ${d.day}: ${d.tickets} tickets`);
  if (plan.unplaced) console.log(`  not placeable by date (put last): ${plan.unplaced}`);
  console.log('Holder: tickets, first number before → after');
  for (const m of plan.moves) console.log(`  ${m.username}: ${m.tickets}, #${m.before} → #${m.after}`);
  process.exit(0);
}
