-- Mines and Chicken Run.
--
-- Like a blackjack hand, a round of these spans several requests: stake, then
-- one decision after another, then cash out or lose. So the round lives here
-- between them rather than in the browser.
--
-- The traps are never stored. They are rebuilt from the seed pair and nonce on
-- every request, so where they are is fixed before the first tile is touched,
-- and a leaked row tells nobody anything.

CREATE TABLE IF NOT EXISTS step_rounds (
  id              bigserial   PRIMARY KEY,
  user_id         bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game            text        NOT NULL CHECK (game IN ('mines', 'chicken')),
  seed_pair_id    bigint      NOT NULL REFERENCES seed_pairs(id),
  nonce           integer     NOT NULL,
  bet             integer     NOT NULL,
  -- How many of the tiles are traps: the mine count, or the cars for a difficulty.
  traps           integer     NOT NULL,
  -- The tiles taken so far, in order, including the one that ended it.
  picks           jsonb       NOT NULL DEFAULT '[]'::jsonb,
  payout          integer,
  idempotency_key text        NOT NULL,
  settled_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

/* One open round per game, so a player cannot run several boards at once. */
CREATE UNIQUE INDEX IF NOT EXISTS step_rounds_one_open_idx
  ON step_rounds (user_id, game) WHERE settled_at IS NULL;

/* A nonce is never reused on a seed pair: the verifier depends on it. */
CREATE UNIQUE INDEX IF NOT EXISTS step_rounds_nonce_idx
  ON step_rounds (seed_pair_id, nonce);

/* A double-tap on Bet is one round, not two. */
CREATE UNIQUE INDEX IF NOT EXISTS step_rounds_idem_idx
  ON step_rounds (user_id, idempotency_key);

CREATE INDEX IF NOT EXISTS step_rounds_user_idx
  ON step_rounds (user_id, game, created_at DESC);
