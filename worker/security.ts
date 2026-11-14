import type { Env } from "./env";

/**
 * Límites en D1, no en KV: KV es eventualmente consistente entre colos y un
 * atacante podría repartir intentos entre ubicaciones. D1 siempre va al primario.
 */
export interface RateLimitResult {
  allowed: boolean;
  retryAfter: number;
}

export async function consumeRateLimit(
  env: Env,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const now = Date.now();
  const resetAt = now + windowSeconds * 1000;

  await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, reset_at)
     VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN reset_at <= ? THEN 1 ELSE count + 1 END,
       reset_at = CASE WHEN reset_at <= ? THEN ? ELSE reset_at END`,
  )
    .bind(key, resetAt, now, now, resetAt)
    .run();

  const row = await env.DB.prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?")
    .bind(key)
    .first<{ count: number; reset_at: number }>();

  const count = Number(row?.count ?? 0);
  const until = Number(row?.reset_at ?? resetAt);
  return {
    allowed: count <= limit,
    retryAfter: Math.max(1, Math.ceil((until - now) / 1000)),
  };
}

export async function clearRateLimit(env: Env, key: string): Promise<void> {
  await env.DB.prepare("DELETE FROM rate_limits WHERE key = ?").bind(key).run();
}

export async function deleteExpiredRateLimits(env: Env): Promise<void> {
  await env.DB.prepare("DELETE FROM rate_limits WHERE reset_at < ?")
    .bind(Date.now() - 24 * 60 * 60 * 1000)
    .run();
}

export function clientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip")?.trim() || "unknown";
}
