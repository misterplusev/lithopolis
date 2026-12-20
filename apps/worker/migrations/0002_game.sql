-- LITHOPOLIS Phase 2: accounts, inventory, survey, crafting
CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  wallet_credits INTEGER NOT NULL DEFAULT 250,
  energy INTEGER NOT NULL DEFAULT 100,
  energy_max INTEGER NOT NULL DEFAULT 100,
  zone_id TEXT NOT NULL DEFAULT 'downtown-core',
  created_at TEXT NOT NULL,
  last_energy_tick TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);

CREATE TABLE IF NOT EXISTS inventory_lots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id INTEGER NOT NULL,
  spawn_id TEXT NOT NULL,
  class TEXT NOT NULL,
  name TEXT NOT NULL,
  units INTEGER NOT NULL,
  stats TEXT NOT NULL,
  acquired_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lots_player ON inventory_lots (player_id);

CREATE TABLE IF NOT EXISTS survey_scans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id INTEGER NOT NULL,
  spawn_id TEXT NOT NULL,
  concentration INTEGER NOT NULL,
  scanned_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  UNIQUE (player_id, spawn_id)
);

CREATE INDEX IF NOT EXISTS idx_scans_player ON survey_scans (player_id);

CREATE TABLE IF NOT EXISTS schematics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  description TEXT NOT NULL,
  slots TEXT NOT NULL,
  base_quality REAL NOT NULL,
  difficulty INTEGER NOT NULL,
  unlocked_tier INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id INTEGER NOT NULL,
  schematic_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  quality REAL NOT NULL,
  stats TEXT NOT NULL,
  condition_max INTEGER NOT NULL,
  condition_current INTEGER NOT NULL,
  provenance TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_items_player ON items (player_id);

INSERT OR IGNORE INTO schematics (id, name, kind, description, slots, base_quality, difficulty, unlocked_tier) VALUES
('field-scanner', 'Field Scanner', 'tool', 'Bootstrap scanner. Reveals live spawns in a district for 24 hours.',
 '[{"slot":0,"class":"crystal","share":0.55,"statWeights":{"conductivity":0.7,"purity":0.3}},{"slot":1,"class":"ore","share":0.45,"statWeights":{"hardness":0.6,"density":0.4}}]',
 0.4, 20, 0),
('hand-harvester', 'Hand Harvester', 'tool', 'Bootstrap harvester. Pulls units from a scanned spawn.',
 '[{"slot":0,"class":"ore","share":0.6,"statWeights":{"hardness":0.6,"density":0.4}},{"slot":1,"class":"liquid","share":0.4,"statWeights":{"corrosion":0.6,"purity":0.4}}]',
 0.4, 25, 0),
('camp-forge', 'Camp Forge', 'station', 'Portable forge for field crafting.',
 '[{"slot":0,"class":"ore","share":0.7,"statWeights":{"hardness":0.7,"density":0.3}},{"slot":1,"class":"biomass","share":0.3,"statWeights":{"bond":0.7,"corrosion":0.3}}]',
 0.5, 40, 1),
('utility-blade', 'Utility Blade', 'weapon', 'First real edge. Cut, harvest, defend.',
 '[{"slot":0,"class":"ore","share":0.6,"statWeights":{"hardness":0.7,"density":0.3}},{"slot":1,"class":"biomass","share":0.2,"statWeights":{"bond":0.6,"elasticity":0.4}},{"slot":2,"class":"liquid","share":0.2,"statWeights":{"corrosion":0.7,"purity":0.3}}]',
 0.6, 50, 1),
('survey-kit', 'Survey Kit', 'tool', 'Long-range scanner with tighter resolution.',
 '[{"slot":0,"class":"crystal","share":0.6,"statWeights":{"conductivity":0.7,"purity":0.3}},{"slot":1,"class":"liquid","share":0.2,"statWeights":{"corrosion":0.5,"thermal":0.5}},{"slot":2,"class":"gas","share":0.2,"statWeights":{"thermal":0.7,"purity":0.3}}]',
 0.7, 60, 2),
('extraction-rig', 'Extraction Rig', 'station', 'Heavy rig for sustained field extraction.',
 '[{"slot":0,"class":"ore","share":0.6,"statWeights":{"hardness":0.6,"density":0.4}},{"slot":1,"class":"crystal","share":0.2,"statWeights":{"purity":0.6,"conductivity":0.4}},{"slot":2,"class":"liquid","share":0.2,"statWeights":{"corrosion":0.6,"thermal":0.4}}]',
 0.75, 70, 2);
