-- What each player shares, one row per character. Kept per owner, so one person's uploads can never
-- replace another's. `entry` is the whole of it, as JSON.
CREATE TABLE chars (
  owner TEXT NOT NULL,
  game TEXT NOT NULL,
  guid TEXT NOT NULL,
  key TEXT NOT NULL,
  updated INTEGER NOT NULL,
  entry TEXT NOT NULL,
  PRIMARY KEY (owner, game, guid)
) WITHOUT ROWID;

-- A browser that wants alerts: where to send them, the keys that encrypt them for it, and
-- when it last visited or got one.
CREATE TABLE subs (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  seen INTEGER NOT NULL
) WITHOUT ROWID;

-- The cooldowns each browser has its bubble on for. `told` is the ready time it last heard about.
CREATE TABLE alerts (
  endpoint TEXT NOT NULL,
  owner TEXT NOT NULL,
  game TEXT NOT NULL,
  guid TEXT NOT NULL,
  kind TEXT NOT NULL,
  cd INTEGER NOT NULL,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  told INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (endpoint, owner, game, guid, kind, cd)
) WITHOUT ROWID;
