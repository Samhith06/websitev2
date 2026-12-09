/* -------------------------------------------------------------------------- */
/* The Christmas raffle: tickets count from 9 December                        */
/* -------------------------------------------------------------------------- */

/*
 * Tickets used to count wagering from the start of the raffle's leaderboard
 * period (1 December). From 9 December 2026 they count only wagering from that
 * day on: every $500 wagered since then is a ticket.
 *
 * counts_from is when a raffle starts counting. NULL means the period's start,
 * which is how every raffle before this one ran.
 */
ALTER TABLE xmas_raffles ADD COLUMN IF NOT EXISTS counts_from timestamptz;

/*
 * The raffle running on 9 December restarts from that day, by the owner's
 * choice: the tickets and wager figures earned on 1–8 December are cleared,
 * so numbers restart at #1 on the next sync. Only an open raffle with nothing
 * drawn is touched.
 */
WITH restarted AS (
  UPDATE xmas_raffles r
     SET counts_from = '2026-12-09 00:00:00+00',
         synced_at   = NULL
   WHERE r.status = 'open'
     AND r.counts_from IS NULL
     AND NOT EXISTS (SELECT 1 FROM xmas_raffle_winners w WHERE w.raffle_id = r.id)
  RETURNING r.id
), dropped_tickets AS (
  DELETE FROM xmas_raffle_tickets t USING restarted x WHERE t.raffle_id = x.id
)
DELETE FROM xmas_raffle_wagers g USING restarted x WHERE g.raffle_id = x.id;
