/* -------------------------------------------------------------------------- */
/* Leaderboard payouts: which winners have been tipped                        */
/* -------------------------------------------------------------------------- */

/*
 * One row per winner whose prize has been sent on Razed, ticked off by hand in
 * /admin/payouts. No row means it has not been marked as sent. Once the whole
 * board is marked paid, every winner on it counts as paid with or without a row.
 */
CREATE TABLE IF NOT EXISTS board_payouts (
  period_id  bigint       NOT NULL REFERENCES lb_periods(id) ON DELETE CASCADE,
  rank       integer      NOT NULL CHECK (rank > 0),
  paid_by    text         NOT NULL,
  paid_at    timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (period_id, rank)
);
