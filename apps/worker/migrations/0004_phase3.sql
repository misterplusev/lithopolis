-- LITHOPOLIS Phase 3: turf claims, ledger, vending market, job board
CREATE TABLE IF NOT EXISTS claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id INTEGER NOT NULL,
  zone_id TEXT NOT NULL,
  q INTEGER NOT NULL,
  r INTEGER NOT NULL,
  harvester_item_id INTEGER NOT NULL,
  stake_credits INTEGER NOT NULL,
  upkeep_credits INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'ACTIVE'
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_cell ON claims (zone_id, q, r);
CREATE INDEX IF NOT EXISTS idx_claims_player ON claims (player_id);
CREATE INDEX IF NOT EXISTS idx_claims_zone_state ON claims (zone_id, state);

CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  kind TEXT NOT NULL,
  actor_id INTEGER,
  counterparty_id INTEGER,
  credits INTEGER NOT NULL,
  ref TEXT
);

CREATE INDEX IF NOT EXISTS idx_ledger_actor ON ledger (actor_id);

CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  price_credits INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN'
);

CREATE INDEX IF NOT EXISTS idx_listings_status ON listings (status, kind);
CREATE INDEX IF NOT EXISTS idx_listings_seller ON listings (seller_id);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  zone_id TEXT NOT NULL,
  job_day TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  brief TEXT NOT NULL,
  requirement TEXT NOT NULL,
  reward_credits INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_by INTEGER,
  accepted_at TEXT,
  completed_at TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN'
);

CREATE INDEX IF NOT EXISTS idx_jobs_day_zone ON jobs (job_day, zone_id);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs (status, zone_id);
CREATE INDEX IF NOT EXISTS idx_jobs_accepted ON jobs (accepted_by);
