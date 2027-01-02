-- Temporary, non-payable Discord test requests. Never used as award records.
CREATE TABLE discord_rehearsal (
  message_id text PRIMARY KEY,
  stream_id text NOT NULL,
  sent_at timestamptz NOT NULL,
  channel_id text,
  post_id text UNIQUE,
  CHECK ((channel_id IS NULL) = (post_id IS NULL))
);
