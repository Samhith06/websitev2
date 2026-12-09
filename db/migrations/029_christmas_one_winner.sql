/* -------------------------------------------------------------------------- */
/* The Christmas raffle: one winner, a $100 bonus buy                         */
/* -------------------------------------------------------------------------- */

/*
 * The raffle went from a 1st/2nd/3rd podium to a single winner who gets a
 * $100 bonus buy (PLACES in lib/store/christmas-raffle.ts). The raffle already
 * running was opened with the three old prizes, so its prize list is rewritten
 * here. A drawn or cancelled raffle keeps what it was drawn for.
 *
 * Any 2nd or 3rd place already pulled on a live raffle no longer has a slot to
 * show in, so it is cleared. On the day this ships nothing has been drawn.
 */
UPDATE xmas_raffles
   SET prizes      = ARRAY['$100 bonus buy', '', ''],
       prize_notes = ARRAY['For the one winner, drawn live on stream', '', '']
 WHERE status IN ('open', 'closed');

DELETE FROM xmas_raffle_winners w
 USING xmas_raffles r
 WHERE r.id = w.raffle_id
   AND r.status IN ('open', 'closed')
   AND w.place > 1;
