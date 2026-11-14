-- Endurecimiento de sesiones y límites de intentos.
-- Aplicar una sola vez sobre la base existente:
--   npx wrangler d1 execute garage-db --remote --file=worker/migrations/0003_security.sql

ALTER TABLE sessions ADD COLUMN last_seen_at INTEGER NOT NULL DEFAULT 0;

-- Las sesiones antiguas se marcan como vistas ahora; además se invalidan todas
-- para obligar a un login limpio con la cookie nueva __Secure-garage_session.
UPDATE sessions SET last_seen_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000;
DELETE FROM sessions;

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_reset ON rate_limits(reset_at);
