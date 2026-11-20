import type { CarStatus, SessionUser, Source } from "../shared/types";
import { normaliseListingUrl } from "../shared/detect";
import { ScrapeError } from "../shared/sources/types";
import {
  burnPassword,
  clearLegacyCookie,
  clearSessionCookie,
  createSessionCookie,
  currentSessionHash,
  destroyCurrentSession,
  getSessionUser,
  hashPassword,
  isReasonableLoginPassword,
  normaliseEmail,
  normaliseName,
  sha256Hex,
  validateEmail,
  validateName,
  validatePassword,
  verifyPassword,
} from "./auth";
import {
  assertChallengeOwned,
  cancelChallenge,
  challengeHtml,
  checkChallenge,
  getChallenge,
  startChallenge,
} from "./challenge";
import {
  deleteCar,
  exportAll,
  getCar,
  insertParsed,
  listCars,
  stats,
  updateCar,
  type ListOptions,
} from "./db";
import type { Env } from "./env";
import { errorResponse, HttpError } from "./errors";
import { openListingPage } from "./http";
import { archiveImage, deleteCarMedia, serveMedia } from "./media";
import { sanitizeParsed, sanitizePatch } from "./payload";
import { fetchWithAllowlist, isAllowedImageUrl } from "./safe-fetch";
import {
  clearRateLimit,
  clientIp,
  consumeRateLimit,
  deleteExpiredRateLimits,
} from "./security";
import {
  createUser,
  deleteAllSessions,
  deleteExpiredSessions,
  deleteOtherSessions,
  findUserByEmail,
  updatePasswordHash,
} from "./users";

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_PROXY_IMAGE_BYTES = 12 * 1024 * 1024;
const BAD_CREDENTIALS = "Correo o contraseña incorrectos.";

function jsonHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...extra,
  };
}

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: jsonHeaders(headers),
  });
}

function jsonWithCookies(data: unknown, status: number, cookies: string[]): Response {
  const headers = new Headers(jsonHeaders());
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(JSON.stringify(data), { status, headers });
}

function sessionPayload(user: SessionUser): { authenticated: true; user: SessionUser } {
  return { authenticated: true, user };
}

function checkOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (!origin) {
    // Los navegadores modernos envían Origin en POST/PATCH. Si falta, solo se
    // acepta cuando Sec-Fetch-Site confirma que la petición nace del propio
    // sitio; así un cliente externo no puede mutar datos con la cookie.
    if (site === "same-origin" || site === "none") return;
    throw new HttpError("forbidden_origin", "Origen no permitido.", { status: 403 });
  }
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    throw new HttpError("forbidden_origin", "Origen no permitido.", { status: 403 });
  }
  if (parsed.origin !== new URL(request.url).origin) {
    throw new HttpError("forbidden_origin", "Origen no permitido.", { status: 403 });
  }
}

function checkFetchSite(request: Request): void {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    throw new HttpError("forbidden_origin", "Origen no permitido.", { status: 403 });
  }
}

function requireJsonContentType(request: Request): void {
  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.startsWith("application/json")) {
    throw new HttpError("unsupported_media_type", "La petición debe ser JSON.", { status: 415 });
  }
}

async function enforceRateLimit(
  env: Env,
  key: string,
  limit: number,
  windowSeconds: number,
  message: string,
): Promise<void> {
  const result = await consumeRateLimit(env, key, limit, windowSeconds);
  if (!result.allowed) {
    throw new HttpError("too_many_attempts", message, {
      status: 429,
      headers: { "retry-after": String(result.retryAfter) },
    });
  }
}

async function readLimitedText(request: Request): Promise<string> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new HttpError("too_large", "La petición es demasiado grande.", { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    throw new HttpError("too_large", "La petición es demasiado grande.", { status: 413 });
  }
  let raw: string;
  try {
    raw = await readLimitedText(request);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError("invalid_json", "La petición no es válida.", { status: 400 });
  }
  if (raw.length > MAX_BODY_BYTES) {
    throw new HttpError("too_large", "La petición es demasiado grande.", { status: 413 });
  }
  try {
    const body = JSON.parse(raw) as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("no object");
    return body as Record<string, unknown>;
  } catch {
    throw new HttpError("invalid_json", "La petición no es válida.", { status: 400 });
  }
}

function parseListOptions(url: URL): ListOptions {
  const statusParam = url.searchParams.get("status");
  const sourceParam = url.searchParams.get("source");
  const sortParam = url.searchParams.get("sort");
  const rawLimit = Number(url.searchParams.get("limit") ?? 500);
  const rawOffset = Number(url.searchParams.get("offset") ?? 0);

  const status =
    statusParam && ["candidate", "shortlist", "discarded", "bought"].includes(statusParam)
      ? (statusParam as CarStatus)
      : "all";
  const source =
    sourceParam && ["wallapop", "cochesnet", "milanuncios", "autoscout24"].includes(sourceParam)
      ? (sourceParam as Source)
      : "all";
  const sort =
    sortParam && ["recent", "price-asc", "price-desc", "km-asc", "year-desc"].includes(sortParam)
      ? (sortParam as ListOptions["sort"])
      : "recent";

  return {
    q: (url.searchParams.get("q") ?? "").slice(0, 200) || undefined,
    status,
    source,
    sort,
    limit: Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 2000) : 500,
    offset: Number.isFinite(rawOffset) ? Math.max(Math.trunc(rawOffset), 0) : 0,
  };
}

function csvValue(value: unknown): string {
  let text = String(value ?? "");
  // Evita que Excel interprete como fórmula un texto que empieza por = + - @.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new HttpError("invalid_path", "La ruta no es válida.", { status: 400 });
  }
}

function safeId(value: string): string {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(value)) {
    throw new HttpError("invalid_id", "El identificador no es válido.", { status: 400 });
  }
  return value;
}

function stringField(body: Record<string, unknown>, key: string): string {
  return typeof body[key] === "string" ? (body[key] as string) : "";
}

async function requireUser(request: Request, env: Env): Promise<SessionUser> {
  const user = await getSessionUser(request, env);
  if (!user) {
    throw new HttpError("unauthorized", "Inicia sesión para entrar en tu garaje.", {
      status: 401,
    });
  }
  return user;
}

async function applyRefresh(
  env: Env,
  userId: string,
  id: string,
  parsed: ReturnType<typeof sanitizeParsed>,
) {
  const car = await getCar(env, userId, id);
  if (!car) throw new HttpError("not_found", "Ese coche no existe.", { status: 404 });

  const known = new Set(car.images.map((image) => image.remote));
  const images = [...car.images];
  for (const remote of parsed.images) {
    if (known.has(remote)) continue;
    images.push({ id: `${parsed.sourceId}-${images.length}`, remote, status: "pending" });
  }

  const priceHistory = [...(car.priceHistory ?? [])];
  if (parsed.price !== undefined && priceHistory.at(-1)?.price !== parsed.price) {
    priceHistory.push({ price: parsed.price, at: new Date().toISOString() });
  }

  const updated = await updateCar(env, userId, id, {
    title: parsed.title,
    brand: parsed.brand,
    model: parsed.model,
    version: parsed.version,
    year: parsed.year,
    price: parsed.price,
    km: parsed.km,
    fuel: parsed.fuel,
    transmission: parsed.transmission,
    power: parsed.power,
    displacement: parsed.displacement,
    doors: parsed.doors,
    seats: parsed.seats,
    bodyType: parsed.bodyType,
    color: parsed.color,
    location: parsed.location,
    seller: parsed.seller,
    sellerType: parsed.sellerType,
    description: parsed.description,
    publishedAt: parsed.publishedAt,
    attributes: parsed.attributes,
    images,
    priceHistory,
    isActive: parsed.isActive !== false,
    archiving: images.some((image) => image.status === "pending"),
    lastSyncedAt: new Date().toISOString(),
    lastCheckedAt: new Date().toISOString(),
    lastError: null,
  });
  if (!updated) throw new HttpError("not_found", "Ese coche no existe.", { status: 404 });
  return updated;
}

async function handleApi(request: Request, env: Env, path: string, url: URL): Promise<Response> {
  const method = request.method.toUpperCase();
  const segments = path.split("/").filter(Boolean);

  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { allow: "GET, HEAD, POST, PATCH, DELETE, OPTIONS" },
    });
  }

  if (method !== "GET" && method !== "HEAD") {
    checkOrigin(request);
    checkFetchSite(request);
    if (method === "POST" || method === "PATCH") requireJsonContentType(request);
  }

  if (path === "/health" && method === "GET") {
    return json({ ok: true, app: "garage" });
  }

  if (path === "/session" && method === "GET") {
    const user = await getSessionUser(request, env);
    return json(user ? sessionPayload(user) : { authenticated: false });
  }

  if (path === "/register" && method === "POST") {
    await enforceRateLimit(
      env,
      `register:ip:${clientIp(request)}`,
      5,
      3600,
      "Demasiados registros desde esta conexión. Espera una hora.",
    );
    await enforceRateLimit(
      env,
      "register:global",
      30,
      3600,
      "El registro está temporalmente limitado. Inténtalo más tarde.",
    );
    const body = await readJson(request);
    const name = normaliseName(stringField(body, "name"));
    const email = normaliseEmail(stringField(body, "email"));
    const password = stringField(body, "password");

    for (const message of [
      validateName(name),
      validateEmail(email),
      validatePassword(password, { email, name }),
    ]) {
      if (message) throw new HttpError("invalid_fields", message, { status: 400 });
    }

    if (await findUserByEmail(env, email)) {
      throw new HttpError("email_taken", "Ya existe una cuenta con ese correo.", { status: 409 });
    }

    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    try {
      await createUser(env, { id, name, email, passwordHash });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (/unique|constraint/i.test(message)) {
        throw new HttpError("email_taken", "Ya existe una cuenta con ese correo.", { status: 409 });
      }
      throw error;
    }

    const user: SessionUser = { id, name, email };
    return jsonWithCookies(sessionPayload(user), 201, [
      await createSessionCookie(env, id),
      clearLegacyCookie(env),
    ]);
  }

  if (path === "/login" && method === "POST") {
    const body = await readJson(request);
    const email = normaliseEmail(stringField(body, "email"));
    const password = stringField(body, "password");

    await enforceRateLimit(
      env,
      `login:ip:${clientIp(request)}`,
      20,
      900,
      "Demasiados intentos desde esta conexión. Espera unos minutos.",
    );

    let emailKey: string | null = null;
    if (email) {
      emailKey = `login:email:${await sha256Hex(email)}`;
      await enforceRateLimit(
        env,
        emailKey,
        10,
        900,
        "Demasiados intentos para esa cuenta. Espera unos minutos.",
      );
    }

    if (!email || !isReasonableLoginPassword(password)) {
      throw new HttpError("bad_credentials", BAD_CREDENTIALS, { status: 401 });
    }

    const found = await findUserByEmail(env, email);
    if (!found) {
      // Mismo coste que una verificación real para no delatar qué correos existen.
      await burnPassword(password);
      throw new HttpError("bad_credentials", BAD_CREDENTIALS, { status: 401 });
    }

    const check = await verifyPassword(password, found.password_hash);
    if (!check.ok) {
      throw new HttpError("bad_credentials", BAD_CREDENTIALS, { status: 401 });
    }

    if (check.needsRehash) {
      try {
        await updatePasswordHash(env, found.id, await hashPassword(password));
      } catch {
        // El login sigue siendo válido aunque no se pueda actualizar el hash.
      }
    }

    if (emailKey) await clearRateLimit(env, emailKey);
    const user: SessionUser = { id: found.id, name: found.name, email: found.email };
    return jsonWithCookies(sessionPayload(user), 200, [
      await createSessionCookie(env, found.id),
      clearLegacyCookie(env),
    ]);
  }

  if (path === "/logout" && method === "POST") {
    await destroyCurrentSession(request, env);
    return jsonWithCookies({ authenticated: false }, 200, [
      clearSessionCookie(env),
      clearLegacyCookie(env),
    ]);
  }

  const user = await requireUser(request, env);
  const userId = user.id;

  if (path === "/account/password" && method === "POST") {
    await enforceRateLimit(
      env,
      `password:user:${userId}`,
      5,
      900,
      "Demasiados cambios de contraseña. Espera unos minutos.",
    );
    const body = await readJson(request);
    const currentPassword = stringField(body, "currentPassword");
    const newPassword = stringField(body, "newPassword");

    const found = await findUserByEmail(env, user.email);
    if (!found || !isReasonableLoginPassword(currentPassword)) {
      throw new HttpError("bad_credentials", "La contraseña actual no es correcta.", {
        status: 400,
      });
    }
    const check = await verifyPassword(currentPassword, found.password_hash);
    if (!check.ok) {
      throw new HttpError("bad_credentials", "La contraseña actual no es correcta.", {
        status: 400,
      });
    }
    if (currentPassword === newPassword) {
      throw new HttpError("same_password", "La nueva contraseña debe ser distinta.", {
        status: 400,
      });
    }
    const issue = validatePassword(newPassword, { email: user.email, name: user.name });
    if (issue) throw new HttpError("invalid_password", issue, { status: 400 });

    await updatePasswordHash(env, userId, await hashPassword(newPassword));
    await deleteOtherSessions(env, userId, await currentSessionHash(request));
    return json(sessionPayload(user));
  }

  if (path === "/account/logout-all" && method === "POST") {
    await deleteAllSessions(env, userId);
    return jsonWithCookies({ authenticated: false }, 200, [
      clearSessionCookie(env),
      clearLegacyCookie(env),
    ]);
  }

  if (segments[0] === "cars") {
    if (segments.length === 1) {
      if (method === "GET") {
        const result = await listCars(env, userId, parseListOptions(url));
        return json(result);
      }
      if (method === "POST") {
        await enforceRateLimit(
          env,
          `cars:create:user:${userId}`,
          120,
          600,
          "Demasiadas altas seguidas. Espera unos minutos.",
        );
        const body = await readJson(request);
        const parsed = sanitizeParsed(body.car ?? body);
        const result = await insertParsed(env, userId, parsed);
        return json(result, result.duplicate ? 200 : 201);
      }
    }

    const id = segments[1] ? safeId(decodeSegment(segments[1])) : "";
    if (id) {
      if (segments.length === 2) {
        if (method === "GET") {
          const car = await getCar(env, userId, id);
          if (!car) throw new HttpError("not_found", "Ese coche no existe.", { status: 404 });
          return json(car);
        }
        if (method === "PATCH") {
          await enforceRateLimit(
            env,
            `cars:patch:user:${userId}`,
            240,
            600,
            "Demasiadas ediciones seguidas. Espera unos minutos.",
          );
          const body = await readJson(request);
          const car = await updateCar(env, userId, id, sanitizePatch(body));
          if (!car) throw new HttpError("not_found", "Ese coche no existe.", { status: 404 });
          return json(car);
        }
        if (method === "DELETE") {
          await enforceRateLimit(
            env,
            `cars:delete:user:${userId}`,
            60,
            600,
            "Demasiados borrados seguidos. Espera unos minutos.",
          );
          const car = await getCar(env, userId, id);
          if (!car) throw new HttpError("not_found", "Ese coche no existe.", { status: 404 });
          await deleteCarMedia(env, id);
          const removed = await deleteCar(env, userId, id);
          if (!removed) throw new HttpError("not_found", "Ese coche no existe.", { status: 404 });
          return new Response(null, { status: 204 });
        }
      }

      if (segments.length === 3 && segments[2] === "media" && method === "POST") {
        await enforceRateLimit(
          env,
          `media:user:${userId}`,
          240,
          600,
          "Demasiadas descargas de fotos seguidas. Espera unos minutos.",
        );
        const body = await readJson(request);
        const index = Number(body.index);
        if (!Number.isInteger(index) || index < 0) {
          throw new HttpError("invalid_index", "Índice de foto no válido.", { status: 400 });
        }
        return json(await archiveImage(env, userId, id, index));
      }

      if (segments.length === 3 && segments[2] === "retry-images" && method === "POST") {
        const car = await getCar(env, userId, id);
        if (!car) throw new HttpError("not_found", "Ese coche no existe.", { status: 404 });
        const images = car.images.map((image) =>
          image.status === "failed" ? { ...image, status: "pending" as const } : image,
        );
        const updated = await updateCar(env, userId, id, {
          images,
          archiving: images.some((image) => image.status !== "ready"),
        });
        return json(updated);
      }

      if (segments.length === 3 && segments[2] === "refresh" && method === "POST") {
        const body = await readJson(request);
        const parsed = sanitizeParsed(body.car ?? body);
        return json(await applyRefresh(env, userId, id, parsed));
      }
    }
  }

  if (path === "/stats" && method === "GET") {
    return json(await stats(env, userId));
  }

  if (path === "/export" && method === "GET") {
    await enforceRateLimit(
      env,
      `export:user:${userId}`,
      30,
      600,
      "Demasiadas exportaciones seguidas. Espera unos minutos.",
    );
    const format = url.searchParams.get("format") === "csv" ? "csv" : "json";
    const cars = await exportAll(env, userId);
    if (format === "json") {
      return new Response(JSON.stringify({ exportedAt: new Date().toISOString(), cars }, null, 2), {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "content-disposition": `attachment; filename="garage-${new Date().toISOString().slice(0, 10)}.json"`,
          "cache-control": "no-store",
        },
      });
    }
    const columns: Array<keyof (typeof cars)[number]> = [
      "source",
      "title",
      "brand",
      "model",
      "version",
      "year",
      "price",
      "km",
      "fuel",
      "transmission",
      "power",
      "location",
      "seller",
      "status",
      "notes",
      "url",
    ];
    const lines = [columns.join(",")];
    for (const car of cars) {
      lines.push(columns.map((column) => csvValue(car[column])).join(","));
    }
    return new Response("\uFEFF" + lines.join("\r\n"), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="garage-${new Date().toISOString().slice(0, 10)}.csv"`,
        "cache-control": "no-store",
      },
    });
  }

  if (path === "/img" && method === "GET") {
    await enforceRateLimit(
      env,
      `img:user:${userId}`,
      300,
      600,
      "Demasiadas fotos seguidas. Espera unos minutos.",
    );
    const raw = url.searchParams.get("u") ?? "";
    let target: URL;
    try {
      target = new URL(raw);
    } catch {
      throw new HttpError("invalid_url", "La foto no es válida.", { status: 400 });
    }
    if (!isAllowedImageUrl(raw)) {
      throw new HttpError("forbidden_host", "Ese servidor de fotos no está permitido.", {
        status: 400,
      });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    let upstream: Response;
    try {
      upstream = await fetchWithAllowlist(
        target.toString(),
        {
          headers: {
            "user-agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36",
            accept: "image/webp,image/*;q=0.8",
            referer: `https://${target.hostname}/`,
          },
          signal: controller.signal,
        },
        isAllowedImageUrl,
      );
    } catch {
      throw new HttpError("image_failed", "No se ha podido cargar la foto.", { status: 502 });
    } finally {
      clearTimeout(timeout);
    }

    const contentType = (upstream.headers.get("content-type") ?? "").split(";")[0].trim();
    const declaredSize = Number(upstream.headers.get("content-length") ?? 0);
    if (!upstream.ok || !contentType.startsWith("image/")) {
      throw new HttpError("image_failed", "No se ha podido cargar la foto.", { status: 502 });
    }
    if (Number.isFinite(declaredSize) && declaredSize > MAX_PROXY_IMAGE_BYTES) {
      throw new HttpError("image_too_large", "La foto es demasiado grande.", { status: 413 });
    }

    const buffer = await upstream.arrayBuffer();
    if (!buffer.byteLength || buffer.byteLength > MAX_PROXY_IMAGE_BYTES) {
      throw new HttpError("image_too_large", "La foto es demasiado grande.", { status: 413 });
    }

    return new Response(buffer, {
      headers: {
        "content-type": contentType,
        "cache-control": "private, max-age=86400",
      },
    });
  }

  if (path === "/fetch" && method === "GET") {
    await enforceRateLimit(
      env,
      `fetch:user:${userId}`,
      40,
      600,
      "Demasiadas descargas de anuncios seguidas. Espera unos minutos.",
    );
    const raw = url.searchParams.get("url") ?? "";
    let ref;
    try {
      ref = normaliseListingUrl(raw);
    } catch (error) {
      if (error instanceof ScrapeError) {
        throw new HttpError(error.code, error.message, { status: 400, hint: error.hint });
      }
      throw new HttpError("invalid_url", "El enlace no es válido.", { status: 400 });
    }

    let page;
    try {
      page = await openListingPage(ref.url, ref.source);
    } catch (error) {
      console.error("fetch_listing_failed", error);
      throw new HttpError(
        "network",
        "No se ha podido conectar con la plataforma.",
        {
          status: 502,
          hint: "Comprueba el enlace o abre el anuncio en tu navegador y sube el HTML guardado.",
        },
      );
    }

    if (page.status === 404 || page.status === 410) {
      throw new HttpError("listing_unavailable", "El anuncio ya no existe o ha sido retirado.", {
        status: 404,
      });
    }
    if (page.blocked) {
      const hard = page.kind === "hard";
      throw new HttpError(
        hard ? "hard_block" : "blocked",
        hard
          ? "La plataforma bloquea la descarga desde este servidor."
          : "La plataforma ha pedido una verificación anti-bot.",
        {
          status: 409,
          hint: hard
            ? `${page.reason ?? "La web rechaza la IP del servidor."} Abre el anuncio en tu navegador, guarda la página con Ctrl+S y súbela desde «Tengo problemas».`
            : "Abre la ventana remota para resolverla o sube el HTML guardado del anuncio.",
        },
      );
    }
    if (!page.stream) {
      throw new HttpError("empty", "La plataforma ha devuelto una página vacía.", { status: 502 });
    }

    return new Response(page.stream, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-upstream-status": String(page.status),
        "x-upstream-url": page.finalUrl,
      },
    });
  }

  if (segments[0] === "challenge") {
    if (segments.length === 1 && method === "POST") {
      await enforceRateLimit(
        env,
        `challenge:user:${userId}`,
        10,
        3600,
        "Demasiadas verificaciones seguidas. Espera una hora.",
      );
      await enforceRateLimit(
        env,
        "challenge:global",
        20,
        3600,
        "El navegador remoto está limitado temporalmente. Inténtalo más tarde.",
      );
      const body = await readJson(request);
      const kind = body.kind === "refresh" ? "refresh" : "import";
      const carId = typeof body.carId === "string" ? body.carId : undefined;
      if (carId) {
        const car = await getCar(env, userId, carId);
        if (!car) throw new HttpError("not_found", "Ese coche no existe.", { status: 404 });
      }
      let info;
      try {
        info = await startChallenge(env, userId, {
          url: stringField(body, "url"),
          kind,
          carId,
        });
      } catch (error) {
        if (error instanceof ScrapeError) {
          throw new HttpError(error.code, error.message, { status: 400, hint: error.hint });
        }
        throw error;
      }
      return json({ challenge: info });
    }
    const id = segments[1] ? safeId(decodeSegment(segments[1])) : "";
    if (id) {
      if (segments.length === 2 && method === "GET") {
        return json({ challenge: await getChallenge(env, userId, id) });
      }
      if (segments.length === 3 && segments[2] === "html" && method === "GET") {
        return challengeHtml(env, userId, id);
      }
      if (segments.length === 3 && segments[2] === "cancel" && method === "POST") {
        return json({ challenge: await cancelChallenge(env, userId, id) });
      }
      if (segments.length === 3 && segments[2] === "focus" && method === "POST") {
        await assertChallengeOwned(env, userId, id);
        return json({ ok: true });
      }
      if (segments.length === 3 && segments[2] === "check" && method === "POST") {
        return json({ challenge: await checkChallenge(env, userId, id) });
      }
    }
  }

  throw new HttpError("not_found", "Ruta no encontrada.", { status: 404 });
}

const SECURITY_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "frame-src https://*.browser.run https://browser.run",
  "worker-src 'none'",
  "manifest-src 'self'",
  "upgrade-insecure-requests",
].join("; ");

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("strict-transport-security", "max-age=31536000; includeSubDomains; preload");
  headers.set("content-security-policy", SECURITY_CSP);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "no-referrer");
  headers.set("x-frame-options", "DENY");
  headers.set(
    "permissions-policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=(), browsing-topics=(), attribution-reporting=()",
  );
  headers.set("cross-origin-opener-policy", "same-origin");
  headers.set("cross-origin-resource-policy", "same-origin");
  headers.set("x-permitted-cross-domain-policies", "none");
  headers.set("x-dns-prefetch-control", "off");
  headers.set("x-robots-tag", "noindex, nofollow, noarchive");
  if (!headers.has("cache-control")) headers.set("cache-control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function redirectTo(url: string, status: number): Response {
  return withSecurityHeaders(Response.redirect(url, status));
}

async function serveStatic(request: Request, env: Env, rest: string): Promise<Response> {
  const url = new URL(request.url);
  let target = rest === "/" ? "/index.html" : rest;
  if (!target.startsWith("/")) target = `/${target}`;

  let response = await env.ASSETS.fetch(new URL(target, url.origin).toString());
  if (response.status === 404 && !/\.[a-z0-9]+$/i.test(target)) {
    response = await env.ASSETS.fetch(new URL("/index.html", url.origin).toString());
  }

  const headers = new Headers(response.headers);
  if (target === "/index.html" || response.status === 404) {
    headers.set("cache-control", "no-cache");
  } else if (target.startsWith("/assets/") || target.startsWith("/fonts/")) {
    headers.set("cache-control", "public, max-age=31536000, immutable");
  } else if (!headers.has("cache-control")) {
    headers.set("cache-control", "public, max-age=3600");
  }
  return withSecurityHeaders(
    new Response(response.body, { status: response.status, headers }),
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const appBase = (env.APP_BASE || "/coches").replace(/\/+$/, "");

    if (url.protocol === "http:") {
      const secure = new URL(request.url);
      secure.protocol = "https:";
      return redirectTo(secure.toString(), 308);
    }

    if (url.pathname === appBase) {
      return redirectTo(`${url.origin}${appBase}/${url.search}`, 301);
    }

    if (!url.pathname.startsWith(appBase)) {
      if (url.pathname === "/" || url.pathname === "") {
        return redirectTo(`${url.origin}${appBase}/`, 302);
      }
      return withSecurityHeaders(new Response("No encontrado", { status: 404 }));
    }

    const rest = url.pathname.slice(appBase.length) || "/";

    try {
      if (rest === "/api" || rest.startsWith("/api/")) {
        return withSecurityHeaders(await handleApi(request, env, rest.slice(4) || "/", url));
      }
      if (rest.startsWith("/media/")) {
        const user = await getSessionUser(request, env);
        if (!user) return new Response("No autorizado", { status: 401 });
        return withSecurityHeaders(
          await serveMedia(env, user.id, rest.slice("/media/".length)),
        );
      }
      return await serveStatic(request, env, rest);
    } catch (error) {
      return withSecurityHeaders(errorResponse(error));
    }
  },

  async scheduled(_controller: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      Promise.allSettled([deleteExpiredSessions(env), deleteExpiredRateLimits(env)]).then(
        () => undefined,
      ),
    );
  },
};
