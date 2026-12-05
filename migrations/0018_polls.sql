-- Meeting polls: the host offers several times, each guest marks the ones
-- that suit them, the host books one of them for everybody.
CREATE TABLE IF NOT EXISTS polls (
  id                 TEXT PRIMARY KEY,               -- also the secret in the shared link
  host_user_id       TEXT NOT NULL,
  event_type_id      TEXT NOT NULL,                  -- duration, buffers and location
  title              TEXT NOT NULL,
  message            TEXT NOT NULL DEFAULT '',
  options_json       TEXT NOT NULL,                  -- start instants, ascending
  places_json        TEXT NOT NULL DEFAULT '[]',
  status             TEXT NOT NULL DEFAULT 'open',   -- open | booking | booked | closed
  booking_id         TEXT,
  booking_started_at INTEGER,
  created_at         INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS polls_host_idx ON polls (host_user_id, created_at);

-- One row per address. The answers live on it, so answering again replaces
-- the previous answer instead of adding a second vote.
CREATE TABLE IF NOT EXISTS poll_participants (
  poll_id         TEXT NOT NULL,
  email           TEXT NOT NULL,
  name            TEXT NOT NULL DEFAULT '',
  tz              TEXT NOT NULL DEFAULT 'UTC',
  tier            TEXT NOT NULL DEFAULT 'normal',    -- required | normal | optional; the host's eyes only
  listed          INTEGER NOT NULL DEFAULT 0,        -- named by the host when the poll was created
  answers_json    TEXT NOT NULL DEFAULT '{}',
  places_json     TEXT NOT NULL DEFAULT '[]',
  note            TEXT NOT NULL DEFAULT '',
  answered_at     INTEGER,
  code_hash       TEXT,
  code_expires_at INTEGER,
  code_attempts   INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  PRIMARY KEY (poll_id, email)
);

-- A booking with many guests (a poll's outcome). NULL for every other one.
ALTER TABLE bookings ADD COLUMN group_json TEXT;
ALTER TABLE bookings ADD COLUMN poll_id TEXT;
-- One poll, one meeting, ever. Whatever two requests believe, the second
-- insert fails here, even after the first was moved or cancelled. A moved
-- meeting's replacement is exempt: it carries the poll on as a reschedule.
CREATE UNIQUE INDEX IF NOT EXISTS bookings_poll_outcome_idx ON bookings (poll_id)
  WHERE poll_id IS NOT NULL AND reschedule_of IS NULL;
CREATE INDEX IF NOT EXISTS bookings_poll_idx ON bookings (poll_id);
