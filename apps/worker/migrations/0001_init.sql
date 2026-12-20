-- LITHOPOLIS Phase 1 schema
CREATE TABLE IF NOT EXISTS waves (
  epoch_day TEXT PRIMARY KEY,
  seed TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  spawn_count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS spawns (
  id TEXT PRIMARY KEY,
  epoch_day TEXT NOT NULL,
  class TEXT NOT NULL,
  name TEXT NOT NULL,
  quality_tier INTEGER NOT NULL,
  composite INTEGER NOT NULL,
  lifespan_days INTEGER NOT NULL,
  born_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  pool_units INTEGER NOT NULL,
  extracted_units INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'ACTIVE'
);

CREATE INDEX IF NOT EXISTS idx_spawns_epoch_day ON spawns (epoch_day);
CREATE INDEX IF NOT EXISTS idx_spawns_active ON spawns (state, expires_at);
CREATE INDEX IF NOT EXISTS idx_spawns_class ON spawns (class);

CREATE TABLE IF NOT EXISTS spawn_stats (
  spawn_id TEXT NOT NULL,
  stat TEXT NOT NULL,
  value INTEGER NOT NULL,
  PRIMARY KEY (spawn_id, stat)
);

CREATE TABLE IF NOT EXISTS spawn_planets (
  spawn_id TEXT NOT NULL,
  zone_id TEXT NOT NULL,
  zone_name TEXT NOT NULL,
  zone_kind TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  peak_x INTEGER NOT NULL,
  peak_y INTEGER NOT NULL,
  peak_conc INTEGER NOT NULL,
  noise_seed TEXT NOT NULL,
  PRIMARY KEY (spawn_id, zone_id)
);

CREATE INDEX IF NOT EXISTS idx_spawn_planets_zone ON spawn_planets (zone_id);

CREATE TABLE IF NOT EXISTS waitlist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  handle TEXT NOT NULL,
  contact TEXT,
  source TEXT,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_waitlist_handle ON waitlist (handle COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL
);
