/**
 * The Christmas raffle smoke test.
 *
 * Runs the real migrations and store against a real Postgres, with Razed's
 * feed replaced by a fake board, and checks the promises the raffle makes:
 * one ticket per $500, numbers unique and never renumbered, the winner is
 * whoever holds the number entered, one prize per person.
 *
 *   DATABASE_URL=postgres://... npm run xmas:smoke
 *
 * It writes rows (a user, a period, a raffle it cancels at the end), so point
 * it at a throwaway database, never at production.
 */
import { rows, write } from '../lib/db';
import * as xmas from '../lib/store/christmas-raffle';

let failures = 0;
function check(name: string, condition: unknown, detail = '') {
  if (condition) console.log(`  ok   ${name}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}
async function refuses(name: string, fn: () => Promise<unknown>, match: RegExp) {
  try {
    await fn();
    check(name, false, 'was not refused');
  } catch (error) {
    check(name, error instanceof xmas.XmasRaffleError && match.test(error.message), (error as Error).message);
  }
}

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. This test needs a real Postgres.');
  process.exit(1);
}

/* Razed, faked: whatever `board` holds is the period's standings. */
let board: Array<{ username: string; wagered: number }> = [];
/** The `from` of the last board read, to check which window a sync asked for. */
let lastFrom = '';
process.env.RAZED_REFERRAL_KEY ||= 'smoke';
globalThis.fetch = (async (input: RequestInfo | URL) => {
  lastFrom = new URL(String(input)).searchParams.get('from') ?? '';
  return new Response(
    JSON.stringify({
      data: board.map((r) => ({ username: r.username, wagered: r.wagered.toFixed(18) })),
      total: board.length,
      last_page: 1,
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}) as typeof fetch;

const stamp = Date.now().toString(36);
const name = (n: string) => `${n}_${stamp}`;

// Whatever a previous run left live would block opening a new one.
for (const r of await rows<{ id: string }>(`SELECT id::text FROM xmas_raffles WHERE status IN ('open', 'closed')`)) {
  await xmas.cancelXmasRaffle(Number(r.id));
}

// Only one monthly period may be open: use it if there is one.
const openPeriod = await rows<{ id: string }>(
  `SELECT id::text FROM lb_periods WHERE type = 'monthly' AND status = 'open' LIMIT 1`,
);
const [period] =
  openPeriod.length > 0
    ? openPeriod
    : await write<{ id: string }>(
        `INSERT INTO lb_periods (type, starts_at, ends_at, status)
         VALUES ('monthly', '2026-12-01T00:00:00Z', '2026-12-31T23:59:59Z', 'open') RETURNING id::text`,
      );
const [user] = await write<{ id: string }>(
  `INSERT INTO users (discord_id, discord_username) VALUES ($1, 'smoke') RETURNING id::text`,
  [`smoke:${stamp}`],
);
await write(`INSERT INTO razed_links (user_id, username, status) VALUES ($1, $2, 'approved')`, [
  user.id,
  name('Snowy'),
]);

console.log('\n== Issuing ==');
const raffle = await xmas.createXmasRaffle({
  title: 'Smoke Raffle',
  periodId: Number(period.id),
  ticketWager: 500,
  prizes: ['60%', 'Bonus buy', 'Bonus buy'],
  prizeNotes: ["of Matty's monthly bonus", 'Split with 3rd', 'Split with 2nd'],
  drawAt: '2026-12-25T00:00:00Z',
  by: 'smoke',
});
await refuses('a second live raffle is refused', () =>
  xmas.createXmasRaffle({ title: 'x', periodId: Number(period.id), ticketWager: 500, prizes: ['a', 'b', 'c'], drawAt: null, by: 'smoke' }),
  /already running/,
);

board = [
  { username: name('Whale'), wagered: 10_100 }, // 20
  { username: name('Snowy'), wagered: 2_750 }, // 5
  { username: name('Mid'), wagered: 1_000 }, // 2
  { username: name('Tiny'), wagered: 499.99 }, // 0
];
const first = await xmas.syncXmasTickets(raffle.id);
check('first sync issues 27 tickets', first.ok && first.issued === 27 && first.total === 27, JSON.stringify(first));

const numbersOf = async (who: string) =>
  (
    await rows<{ number: number }>(
      'SELECT number FROM xmas_raffle_tickets WHERE raffle_id = $1 AND razed_key = $2 ORDER BY number',
      [raffle.id, who.toLowerCase()],
    )
  ).map((r) => r.number);
check('biggest wagerer is numbered first', (await numbersOf(name('Whale'))).join() === Array.from({ length: 20 }, (_, i) => i + 1).join());
check('$499.99 earns nothing', (await numbersOf(name('Tiny'))).length === 0);

board[1].wagered = 3_100; // 6 tickets now
const second = await xmas.syncXmasTickets(raffle.id);
check('only the newly owed ticket is issued', second.ok && second.issued === 1 && second.total === 28, JSON.stringify(second));
check('the new ticket takes the next number', (await numbersOf(name('Snowy'))).join() === '21,22,23,24,25,28');
const third = await xmas.syncXmasTickets(raffle.id);
check('a repeat sync issues nothing', third.ok && third.issued === 0);
check(
  'with no counts_from, the board is read from the period start',
  lastFrom === `${raffle.periodStartsAt.slice(0, 10)} 00:00:00` && !raffle.countsFromMidPeriod,
  lastFrom,
);

board[0].wagered = 9_000; // restated downwards
await xmas.syncXmasTickets(raffle.id);
check('tickets are never taken back', (await numbersOf(name('Whale'))).length === 20);

const dupes = await rows<{ n: string }>(
  'SELECT COUNT(*) - COUNT(DISTINCT number) AS n FROM xmas_raffle_tickets WHERE raffle_id = $1',
  [raffle.id],
);
check('every number is unique', Number(dupes[0].n) === 0);

const fresh = (await xmas.liveXmasRaffle())!;
const mine = await xmas.ticketsForUser(fresh, Number(user.id));
check(
  'a member sees their tickets through their link',
  mine.state === 'linked' && mine.numbers.length === 6 && mine.toNext === 400,
  JSON.stringify(mine),
);
check('prize notes are stored', fresh.prizeNotes[0] === "of Matty's monthly bonus" && fresh.prizes[1] === 'Bonus buy');
check('ranges fold runs', xmas.rangeLabel(xmas.toRanges([21, 22, 23, 24, 25, 28])) === '#21–#25, #28');

console.log('\n== Drawing ==');
await refuses('no draw while tickets are open', () => xmas.pullWinner({ raffleId: raffle.id, place: 1, ticketNumber: 1, by: 'smoke' }), /Close the tickets/);
board[3].wagered = 600; // arrives in the last sync before closing
const closed = await xmas.closeXmasTickets(raffle.id);
check('closing runs a last sync', closed.total === 29, JSON.stringify(closed));
board[2].wagered = 50_000;
const late = await xmas.syncXmasTickets(raffle.id);
check('no tickets after closing', !late.ok);

const w1 = await xmas.pullWinner({ raffleId: raffle.id, place: 1, ticketNumber: 28, by: 'smoke' });
check('the holder of the number wins', w1.razedUsername === name('Snowy') && w1.member?.userId === Number(user.id));
// One winner (PLACES): pulling 1st finishes the draw.
check('one winner finishes the draw', (await xmas.featuredXmasRaffle())?.status === 'drawn');
await refuses('no second pull once drawn', () => xmas.pullWinner({ raffleId: raffle.id, place: 1, ticketNumber: 3, by: 'smoke' }), /already been drawn/);
await xmas.undoWinner(raffle.id, 1);
check('repick reopens the draw', (await xmas.liveXmasRaffle())?.status === 'closed');
await refuses('an unheld number is refused', () => xmas.pullWinner({ raffleId: raffle.id, place: 1, ticketNumber: 99, by: 'smoke' }), /Nobody holds ticket #99/);
await xmas.pullWinner({ raffleId: raffle.id, place: 1, ticketNumber: 3, by: 'smoke' });
const winners = await xmas.winnersOf(raffle.id);
check('the repicked winner reads back', winners.map((w) => w.ticketNumber).join() === '3');

await write(`UPDATE xmas_raffles SET status = 'cancelled' WHERE id = $1`, [raffle.id]);

console.log('\n== Counting from a later day ==');
const later = await xmas.createXmasRaffle({
  title: 'Smoke Raffle Later',
  periodId: Number(period.id),
  ticketWager: 500,
  prizes: ['$100 bonus buy', '', ''],
  drawAt: null,
  by: 'smoke',
});
const startDay = new Date(later.periodStartsAt);
const midDay = new Date(startDay.getTime() + 8 * 86_400_000).toISOString().slice(0, 10);
await write(`UPDATE xmas_raffles SET counts_from = $2 WHERE id = $1`, [later.id, `${midDay}T00:00:00Z`]);
board = [{ username: name('Late'), wagered: 1_200 }];
const laterSync = await xmas.syncXmasTickets(later.id);
check('a raffle counting from a later day reads the board from that day', lastFrom === `${midDay} 00:00:00`, lastFrom);
check('tickets from that day are issued from #1', laterSync.ok && laterSync.issued === 2 && laterSync.total === 2, JSON.stringify(laterSync));
const laterRead = (await xmas.liveXmasRaffle())!;
check('the raffle knows it counts from mid-period', laterRead.countsFromMidPeriod && laterRead.countsFrom.startsWith(midDay));
await write(`UPDATE xmas_raffles SET counts_from = $2 WHERE id = $1`, [later.id, '2000-01-01T00:00:00Z']);
const clamped = (await xmas.liveXmasRaffle())!;
check('counts_from before the period clamps to the period start', clamped.countsFrom === clamped.periodStartsAt && !clamped.countsFromMidPeriod);

// Leave the database as we found it: nothing live.
await write(`UPDATE xmas_raffles SET status = 'cancelled' WHERE id = $1`, [later.id]);

console.log(failures ? `\n${failures} check(s) failed.` : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
