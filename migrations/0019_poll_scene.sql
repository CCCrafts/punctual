-- The opening scene of a poll: the host's own lines, and optional photos.
ALTER TABLE polls ADD COLUMN story TEXT NOT NULL DEFAULT '';
ALTER TABLE polls ADD COLUMN show_guests INTEGER NOT NULL DEFAULT 0;
ALTER TABLE poll_participants ADD COLUMN avatar_key TEXT;
