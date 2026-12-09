/* -------------------------------------------------------------------------- */
/* The Christmas raffle: tickets earned by wagering                           */
/* -------------------------------------------------------------------------- */

/*
 * How it runs:
 *
 *   1. The owner opens the raffle against a leaderboard period, with a dollar
 *      figure per ticket ($500) and a prize for 1st, 2nd and 3rd.
 *   2. Every sync reads that period's Razed board. Each wagerer is owed
 *      floor(wagered / ticket_wager) tickets; any they are owed and do not yet
 *      hold are issued with the next free numbers. Numbers are never reused or
 *      renumbered, so a ticket a viewer has seen keeps its number.
 *   3. Staff close the tickets (one last sync), which fixes the range 1..N.
 *   4. On Christmas Day the admin picks a number at random, enters it for a
 *      place, and the holder of that ticket is the winner of that place.
 *
 * Tickets belong to a Razed username, not to a site account: everybody on the
 * board earns them, and a member sees theirs once their Razed link is approved.
 *
 * Only one raffle is live (open or closed) at a time.
 */
CREATE TABLE IF NOT EXISTS xmas_raffles (
  id            bigserial     PRIMARY KEY,
  title         text          NOT NULL,
  period_id     bigint        NOT NULL REFERENCES lb_periods(id),
  -- Dollars wagered per ticket.
  ticket_wager  numeric(12,2) NOT NULL CHECK (ticket_wager > 0),
  -- What each place wins, as words: '$1,000', 'PS5'. Index 0 is 1st.
  prizes        text[]        NOT NULL,
  -- A line under each prize, saying what it is: 'of Matty's monthly bonus'.
  prize_notes   text[]        NOT NULL DEFAULT '{}',
  -- 'open' (tickets still being issued) | 'closed' (range fixed, drawing)
  -- | 'drawn' (every place filled) | 'cancelled'
  status        text          NOT NULL DEFAULT 'open',
  -- When the draw happens, for the countdown. Display only.
  draw_at       timestamptz,
  synced_at     timestamptz,
  created_by    text          NOT NULL DEFAULT '',
  created_at    timestamptz   NOT NULL DEFAULT now(),
  closed_at     timestamptz,
  finished_at   timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS xmas_raffles_one_live_idx
  ON xmas_raffles ((status IN ('open', 'closed')))
  WHERE status IN ('open', 'closed');

/* What each wagerer had wagered at the last sync, for "N to your next ticket". */
CREATE TABLE IF NOT EXISTS xmas_raffle_wagers (
  raffle_id       bigint        NOT NULL REFERENCES xmas_raffles(id) ON DELETE CASCADE,
  -- lower(razed username): the key tickets are held under.
  razed_key       text          NOT NULL,
  razed_username  text          NOT NULL,
  wagered         numeric(14,2) NOT NULL DEFAULT 0,
  updated_at      timestamptz   NOT NULL DEFAULT now(),
  PRIMARY KEY (raffle_id, razed_key)
);

/* One row per ticket. The primary key is what makes every number unique. */
CREATE TABLE IF NOT EXISTS xmas_raffle_tickets (
  raffle_id       bigint       NOT NULL REFERENCES xmas_raffles(id) ON DELETE CASCADE,
  number          integer      NOT NULL CHECK (number > 0),
  razed_key       text         NOT NULL,
  razed_username  text         NOT NULL,
  issued_at       timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (raffle_id, number)
);

CREATE INDEX IF NOT EXISTS xmas_raffle_tickets_holder_idx
  ON xmas_raffle_tickets (raffle_id, razed_key, number);

/*
 * The winning tickets. One per place, a ticket can win only once, and the
 * foreign key means a number nobody holds can never be recorded as a win.
 */
CREATE TABLE IF NOT EXISTS xmas_raffle_winners (
  raffle_id       bigint       NOT NULL REFERENCES xmas_raffles(id) ON DELETE CASCADE,
  place           integer      NOT NULL CHECK (place BETWEEN 1 AND 3),
  ticket_number   integer      NOT NULL,
  razed_key       text         NOT NULL,
  razed_username  text         NOT NULL,
  drawn_by        text         NOT NULL DEFAULT '',
  drawn_at        timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (raffle_id, place),
  UNIQUE (raffle_id, ticket_number),
  -- One prize per person.
  UNIQUE (raffle_id, razed_key),
  FOREIGN KEY (raffle_id, ticket_number) REFERENCES xmas_raffle_tickets (raffle_id, number)
);
