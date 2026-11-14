import type { SessionUser } from "../shared/types";
import type { Env } from "./env";

export interface UserRow extends SessionUser {
  password_hash: string;
  created_at: string;
  updated_at: string;
}

const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_TOUCH_MS = 60 * 60 * 1000;
const MAX_SESSIONS_PER_USER = 10;

export async function findUserByEmail(env: Env, email: string): Promise<UserRow | undefined> {
  const row = await env.DB.prepare("SELECT * FROM users WHERE email = ?")
    .bind(email)
    .first<UserRow>();
  return row ?? undefined;
}

export interface NewUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
}

/**
 * Crea la cuenta. No adopta coches huérfanos: cualquier coche sin dueño queda
 * invisible y no puede ser reclamado por un registro posterior.
 */
export async function createUser(env: Env, user: NewUser): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO users (id, email, name, password_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(user.id, user.email, user.name, user.passwordHash, now, now)
    .run();
}

export async function updatePasswordHash(
  env: Env,
  userId: string,
  passwordHash: string,
): Promise<void> {
  await env.DB.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?")
    .bind(passwordHash, new Date().toISOString(), userId)
    .run();
}

export async function createSessionRow(
  env: Env,
  tokenHash: string,
  userId: string,
  expiresAt: number,
): Promise<void> {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM sessions
       WHERE user_id = ?
         AND token_hash NOT IN (
           SELECT token_hash FROM sessions
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT ?
         )`,
    ).bind(userId, userId, MAX_SESSIONS_PER_USER - 1),
    env.DB.prepare(
      `INSERT INTO sessions (token_hash, user_id, expires_at, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).bind(tokenHash, userId, expiresAt, new Date(now).toISOString(), now),
  ]);
}

export async function findSessionUser(
  env: Env,
  tokenHash: string,
): Promise<SessionUser | undefined> {
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT u.id, u.name, u.email, s.last_seen_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?
       AND s.expires_at > ?
       AND (s.last_seen_at = 0 OR s.last_seen_at > ?)`,
  )
    .bind(tokenHash, now, now - SESSION_IDLE_MS)
    .first<SessionUser & { last_seen_at: number }>();
  if (!row) return undefined;

  // Actualizar como mucho una vez por hora para no gastar escrituras D1.
  if (!row.last_seen_at || now - row.last_seen_at > SESSION_TOUCH_MS) {
    try {
      await env.DB.prepare("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?")
        .bind(now, tokenHash)
        .run();
    } catch {
      // La sesión sigue siendo válida aunque no se pueda actualizar el latido.
    }
  }

  return { id: row.id, name: row.name, email: row.email };
}

export async function deleteSessionRow(env: Env, tokenHash: string): Promise<void> {
  await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
}

export async function deleteOtherSessions(
  env: Env,
  userId: string,
  keepTokenHash: string | null,
): Promise<void> {
  if (keepTokenHash) {
    await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?")
      .bind(userId, keepTokenHash)
      .run();
    return;
  }
  await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId).run();
}

export async function deleteAllSessions(env: Env, userId: string): Promise<void> {
  await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId).run();
}

export async function deleteExpiredSessions(env: Env): Promise<void> {
  const now = Date.now();
  await env.DB.prepare(
    "DELETE FROM sessions WHERE expires_at <= ? OR (last_seen_at > 0 AND last_seen_at <= ?)",
  )
    .bind(now, now - SESSION_IDLE_MS)
    .run();
}
