CREATE TABLE discord_giveaway_claims (
  id text PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id),
  discord_id text NOT NULL,
  kick_id text NOT NULL,
  kick_name text NOT NULL,
  stream_id text NOT NULL,
  sent_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  channel_id text,
  post_id text UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','rejected')),
  draw_ref text,
  coins integer CHECK (coins > 0),
  decided_by text,
  decided_at timestamptz,
  suggested_coins integer,
  ledger_id bigint UNIQUE REFERENCES coin_ledger(id),
  next_attempt timestamptz NOT NULL DEFAULT now(),
  CHECK ((channel_id IS NULL) = (post_id IS NULL)),
  CHECK ((status = 'paid') = (coins IS NOT NULL AND draw_ref IS NOT NULL AND ledger_id IS NOT NULL))
);
CREATE UNIQUE INDEX discord_claim_draw ON discord_giveaway_claims(stream_id,kick_id,lower(draw_ref))
 WHERE status='paid';
CREATE INDEX discord_claim_delivery ON discord_giveaway_claims(next_attempt,received_at) WHERE post_id IS NULL;
CREATE INDEX discord_claim_ticket ON discord_giveaway_claims(discord_id,stream_id);
CREATE INDEX discord_claim_recent ON discord_giveaway_claims(kick_id,received_at);
