-- The Kick account the site replies in chat as.
--
-- One row at most. It has its own table because /admin/settings lists every row
-- of `settings`, and these tokens must never be shown on a screen.

CREATE TABLE IF NOT EXISTS kick_bot (
  id            integer     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  kick_user_id  text        NOT NULL,
  kick_username text        NOT NULL,
  access_token  text        NOT NULL,
  refresh_token text,
  expires_at    timestamptz NOT NULL,
  connected_at  timestamptz NOT NULL DEFAULT now()
);
