import type { ChallengeInfo } from "../shared/types";
import { normaliseListingUrl } from "../shared/detect";
import {
  closeSession,
  connectPage,
  evaluate,
  getCookies,
  targetId,
  waitForReady,
  type BrowserBinding,
} from "./browser";
import type { Env } from "./env";
import { HttpError } from "./errors";
import { classifyPage, downloadListingPage, type BlockKind } from "./http";

const CHALLENGE_TTL = 600;
const CHALLENGE_TIMEOUT_MS = 5 * 60_000;
const MIN_CHECK_INTERVAL_MS = 1500;

interface ChallengeRecord {
  info: ChallengeInfo;
  userId: string;
  sessionId: string;
  targetId: string;
  createdAt: number;
}

const inFlight = new Map<string, Promise<ChallengeInfo>>();
const lastCheck = new Map<string, number>();

const HARD_BLOCK_HINT =
  "La ventana remota usa una IP de centro de datos y la plataforma la rechaza, así que no hay captcha que resolver. Abre el anuncio en tu navegador y súbelo desde «Tengo problemas».";

function hardBlockMessage(reason: string): string {
  return `${reason} No hay ningún captcha que puedas resolver en la ventana remota.`;
}

function key(id: string): string {
  return `challenge:${id}`;
}

function htmlKey(id: string): string {
  return `challenge-html:${id}`;
}

async function save(env: Env, record: ChallengeRecord): Promise<void> {
  await env.MEDIA.put(key(record.info.id), JSON.stringify(record), {
    expirationTtl: CHALLENGE_TTL,
  });
}

async function load(env: Env, id: string): Promise<ChallengeRecord | null> {
  const raw = await env.MEDIA.get(key(id));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ChallengeRecord;
  } catch {
    return null;
  }
}

async function loadOwned(
  env: Env,
  id: string,
  userId: string,
): Promise<ChallengeRecord | null> {
  const record = await load(env, id);
  if (!record || record.userId !== userId) return null;
  return record;
}

function notActive(): HttpError {
  return new HttpError("not_found", "La verificación ya no está activa.", { status: 404 });
}

function finish(
  record: ChallengeRecord,
  status: ChallengeInfo["status"],
  patch: Partial<ChallengeInfo> = {},
): ChallengeRecord {
  record.info = {
    ...record.info,
    ...patch,
    status,
    updatedAt: new Date().toISOString(),
  };
  return record;
}

function browserError(error: unknown): HttpError {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("429") || message.toLowerCase().includes("rate limit")) {
    return new HttpError(
      "browser_busy",
      "El navegador remoto está ocupado ahora mismo.",
      {
        status: 429,
        hint: "Espera unos segundos y vuelve a intentarlo. El plan gratuito limita las sesiones simultáneas.",
      },
    );
  }
  if (message.includes("limit") || message.includes("quota")) {
    return new HttpError(
      "browser_quota",
      "Se ha agotado la cuota diaria del navegador remoto.",
      { status: 429, hint: "Mañana se renueva. Mientras tanto puedes importar subiendo el HTML guardado." },
    );
  }
  console.error("browser_challenge_failed", error);
  return new HttpError("browser_error", "No se ha podido abrir la verificación remota.", {
    status: 502,
    hint: "Espera unos segundos y vuelve a intentarlo o sube el HTML guardado del anuncio.",
  });
}

export async function startChallenge(
  env: Env,
  userId: string,
  options: { url: string; kind: "import" | "refresh"; carId?: string },
): Promise<ChallengeInfo> {
  const ref = normaliseListingUrl(options.url);
  const id = crypto.randomUUID();

  let sessionId = "";
  try {
    const session = await env.BROWSER.acquire({
      keepAlive: 300_000,
      targets: true,
      liveViewUrlExpiresInMs: 600_000,
    });
    sessionId = session.sessionId;

    const target = await env.BROWSER.devtools.newTarget(sessionId, ref.url);
    const tid = targetId(target);
    if (!tid) throw new Error("La pestaña remota no tiene identificador.");

    const liveView = await env.BROWSER.getLiveView(sessionId, {
      targetId: tid,
      mode: "tab",
      expiresInMs: 600_000,
    });

    const now = new Date().toISOString();
    const info: ChallengeInfo = {
      id,
      kind: options.kind,
      status: "pending",
      source: ref.source,
      url: ref.url,
      message: "Resuelve la verificación en la ventana remota.",
      hint: "La ventana se abre en live.browser.run. Detectamos cuándo desaparece el captcha y seguimos solos.",
      carId: options.carId,
      liveViewUrl: liveView.devtoolsFrontendUrl,
      createdAt: now,
      updatedAt: now,
    };

    await save(env, {
      info,
      userId,
      sessionId,
      targetId: tid,
      createdAt: Date.now(),
    });
    return info;
  } catch (error) {
    if (sessionId) await closeSession(env, sessionId);
    if (error instanceof HttpError) throw error;
    throw browserError(error);
  }
}

async function pageState(
  env: Env,
  record: ChallengeRecord,
): Promise<{
  kind: BlockKind;
  reason?: string;
  ready: boolean;
  title: string;
  textLength: number;
}> {
  const client = await connectPage(env, record.sessionId, record.targetId);
  try {
    const readyState = await waitForReady(client, 5_000);
    const state = await evaluate<{ title: string; ready: string; text: string }>(
      client,
      `(() => ({
        title: document.title,
        ready: document.readyState,
        text: (document.body?.innerText ?? "").slice(0, 4000)
      }))()`,
    );
    const title = state?.title ?? "";
    const text = state?.text ?? "";
    const classification = classifyPage(200, `${title}\n${text}`);
    return {
      kind: classification.kind,
      reason: classification.reason,
      ready:
        readyState === "complete" ||
        readyState === "interactive" ||
        state?.ready === "complete" ||
        state?.ready === "interactive",
      title,
      textLength: text.trim().length,
    };
  } finally {
    client.close();
  }
}

async function cookieHeader(env: Env, sessionId: string, target: URL): Promise<string> {
  const cookies = await getCookies(env, sessionId);
  const host = target.hostname;
  return cookies
    .filter((cookie) => {
      const domain = cookie.domain.replace(/^\./, "");
      return host === domain || host.endsWith(`.${domain}`);
    })
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join("; ");
}

async function runCheck(env: Env, record: ChallengeRecord): Promise<ChallengeInfo> {
  const id = record.info.id;
  const cacheKey = `${record.userId}:${id}`;
  if (record.info.status !== "pending") return record.info;

  const last = lastCheck.get(cacheKey) ?? 0;
  if (Date.now() - last < MIN_CHECK_INTERVAL_MS) return record.info;
  lastCheck.set(cacheKey, Date.now());

  if (Date.now() - record.createdAt > CHALLENGE_TIMEOUT_MS) {
    await closeSession(env, record.sessionId);
    lastCheck.delete(cacheKey);
    finish(record, "failed", {
      error: "La verificación ha caducado. Vuelve a intentarlo.",
    });
    await save(env, record);
    return record.info;
  }

  try {
    const state = await pageState(env, record);

    if (state.kind === "hard" && state.ready && state.textLength >= 40) {
      await closeSession(env, record.sessionId);
      lastCheck.delete(cacheKey);
      const reason = state.reason ?? "La plataforma ha bloqueado la ventana remota.";
      finish(record, "failed", {
        hardBlock: true,
        blockReason: reason,
        message: "La plataforma bloquea la ventana remota.",
        error: hardBlockMessage(reason),
        hint: HARD_BLOCK_HINT,
      });
      await save(env, record);
      return record.info;
    }

    if (
      !state.ready ||
      state.textLength < 40 ||
      state.kind !== "none" ||
      Date.now() - record.createdAt < 4_000
    ) {
      record.info = { ...record.info, updatedAt: new Date().toISOString() };
      await save(env, record);
      return record.info;
    }

    const cookie = await cookieHeader(env, record.sessionId, new URL(record.info.url));
    await closeSession(env, record.sessionId);

    const page = await downloadListingPage(record.info.url, record.info.source, cookie);

    if (page.status === 404 || page.status === 410) {
      finish(record, "failed", {
        error: "El anuncio ya no existe o ha sido retirado.",
      });
      await save(env, record);
      return record.info;
    }

    if (page.blocked || !page.body) {
      const hard = page.kind === "hard";
      const reason =
        page.reason ??
        `La plataforma ha respondido con HTTP ${page.status} al guardar el anuncio.`;
      finish(record, "failed", {
        hardBlock: hard,
        blockReason: reason,
        error: hard ? hardBlockMessage(reason) : reason,
        hint: hard
          ? HARD_BLOCK_HINT
          : "La comprobación no se ha completado. Vuelve a intentarlo o sube el HTML guardado.",
      });
      await save(env, record);
      return record.info;
    }

    await env.MEDIA.put(htmlKey(id), page.body, {
      expirationTtl: CHALLENGE_TTL,
      metadata: { contentType: "text/html; charset=utf-8" },
    });

    const latest = await load(env, id);
    if (!latest || latest.userId !== record.userId || latest.info.status !== "pending") {
      return latest?.info ?? record.info;
    }

    lastCheck.delete(cacheKey);
    finish(record, "solved");
    await save(env, record);
    return record.info;
  } catch (error) {
    await closeSession(env, record.sessionId);
    lastCheck.delete(cacheKey);
    finish(record, "failed", {
      error: error instanceof Error ? error.message : "No se ha podido comprobar la verificación.",
    });
    await save(env, record);
    return record.info;
  }
}

export async function checkChallenge(
  env: Env,
  userId: string,
  id: string,
): Promise<ChallengeInfo> {
  const record = await loadOwned(env, id, userId);
  if (!record) throw notActive();
  if (record.info.status !== "pending") return record.info;

  const cacheKey = `${userId}:${id}`;
  const running = inFlight.get(cacheKey);
  if (running) return running;
  const run = runCheck(env, record).finally(() => inFlight.delete(cacheKey));
  inFlight.set(cacheKey, run);
  return run;
}

export async function getChallenge(
  env: Env,
  userId: string,
  id: string,
): Promise<ChallengeInfo> {
  const record = await loadOwned(env, id, userId);
  if (!record) throw notActive();
  return record.info.status === "pending" ? checkChallenge(env, userId, id) : record.info;
}

export async function assertChallengeOwned(
  env: Env,
  userId: string,
  id: string,
): Promise<void> {
  const record = await loadOwned(env, id, userId);
  if (!record) throw notActive();
}

export async function challengeHtml(
  env: Env,
  userId: string,
  id: string,
): Promise<Response> {
  const record = await loadOwned(env, id, userId);
  if (!record) throw notActive();
  const stored = await env.MEDIA.getWithMetadata<{ contentType?: string }>(htmlKey(id), "stream");
  if (!stored.value) {
    throw new HttpError("not_found", "Todavía no hay contenido para esta verificación.", {
      status: 404,
    });
  }
  return new Response(stored.value, {
    headers: {
      "content-type": stored.metadata?.contentType ?? "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function cancelChallenge(
  env: Env,
  userId: string,
  id: string,
): Promise<ChallengeInfo> {
  const record = await loadOwned(env, id, userId);
  if (!record) throw notActive();
  await closeSession(env, record.sessionId);
  await env.MEDIA.delete(htmlKey(id));
  lastCheck.delete(`${userId}:${id}`);
  finish(record, "cancelled");
  await env.MEDIA.put(key(id), JSON.stringify(record), { expirationTtl: 300 });
  return record.info;
}

export type { BrowserBinding };
