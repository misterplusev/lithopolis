-- LITHOPOLIS Phase 2: Seattle geo tiles (real OSM-derived geometry)
CREATE TABLE IF NOT EXISTS geo_tiles (
  zone_id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
