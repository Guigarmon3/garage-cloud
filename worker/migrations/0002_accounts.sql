-- 0002_accounts.sql
-- Convierte el garaje de contraseña única en cuentas por correo.
-- Los coches existentes quedan con user_id = NULL hasta que se registre la
-- primera cuenta, que los adopta (ver worker/users.ts).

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
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

DROP TABLE IF EXISTS cars_new;

CREATE TABLE cars_new (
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
  images TEXT NOT NULL DEFAULT '[]',
  attributes TEXT NOT NULL DEFAULT '{}',
  price_history TEXT NOT NULL DEFAULT '[]',
  photos_ready INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  archiving INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_synced_at TEXT,
  last_error TEXT
);

INSERT INTO cars_new (
  id, user_id, source, source_id, url, title, brand, model, version, year,
  price, km, fuel, transmission, power, displacement, doors, seats, body_type,
  color, location, seller, seller_type, description, published_at, status,
  notes, images, attributes, price_history, photos_ready, is_active, archiving,
  created_at, updated_at, last_synced_at, last_error
)
SELECT
  id, NULL, source, source_id, url, title, brand, model, version, year,
  price, km, fuel, transmission, power, displacement, doors, seats, body_type,
  color, location, seller, seller_type, description, published_at, status,
  notes, images, attributes, price_history, photos_ready, is_active, archiving,
  created_at, updated_at, last_synced_at, last_error
FROM cars;

DROP TABLE cars;

ALTER TABLE cars_new RENAME TO cars;

CREATE INDEX IF NOT EXISTS idx_cars_user ON cars(user_id);
CREATE INDEX IF NOT EXISTS idx_cars_user_status ON cars(user_id, status);
CREATE INDEX IF NOT EXISTS idx_cars_user_created ON cars(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cars_status ON cars(status);
CREATE INDEX IF NOT EXISTS idx_cars_source ON cars(source);
CREATE INDEX IF NOT EXISTS idx_cars_created ON cars(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cars_price ON cars(price);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cars_user_source ON cars(user_id, source, source_id);
