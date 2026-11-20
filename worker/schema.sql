-- Esquema de Garage para D1.
-- Se aplica con: npm run db:init

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_reset ON rate_limits(reset_at);

CREATE TABLE IF NOT EXISTS cars (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  brand TEXT,
  model TEXT,
  version TEXT,
  year INTEGER,
  price INTEGER,
  km INTEGER,
  fuel TEXT,
  transmission TEXT,
  power INTEGER,
  displacement INTEGER,
  doors INTEGER,
  seats INTEGER,
  body_type TEXT,
  color TEXT,
  location TEXT,
  seller TEXT,
  seller_type TEXT,
  description TEXT,
  published_at TEXT,
  status TEXT NOT NULL DEFAULT 'candidate',
  notes TEXT,
  nego_ask INTEGER,
  nego_offer INTEGER,
  nego_max INTEGER,
  nego_pitch TEXT,
  nego_why TEXT,
  nego_step INTEGER,
  val_value INTEGER,
  val_floor INTEGER,
  val_check INTEGER,
  val_note TEXT,
  top_pick INTEGER NOT NULL DEFAULT 0,
  top_pick_why TEXT,
  images TEXT NOT NULL DEFAULT '[]',
  attributes TEXT NOT NULL DEFAULT '{}',
  price_history TEXT NOT NULL DEFAULT '[]',
  photos_ready INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  archiving INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_synced_at TEXT,
  last_checked_at TEXT,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_cars_user ON cars(user_id);
CREATE INDEX IF NOT EXISTS idx_cars_user_status ON cars(user_id, status);
CREATE INDEX IF NOT EXISTS idx_cars_user_created ON cars(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cars_status ON cars(status);
CREATE INDEX IF NOT EXISTS idx_cars_source ON cars(source);
CREATE INDEX IF NOT EXISTS idx_cars_created ON cars(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cars_price ON cars(price);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cars_user_source ON cars(user_id, source, source_id);
