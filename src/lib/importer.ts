import type { Car, ImportResponse } from "@shared/types";
import {
  ApiError,
  BASE,
  archiveMedia,
  getCar,
  refreshParsed,
  resetFailedImages,
  saveCar,
  startChallenge,
} from "../api";

interface FetchedPage {
  html: string;
  finalUrl: string;
}

function parse(html: string, url: string) {
  return import("./parse-listing").then((module) => module.parseListingHtml(html, url));
}

async function fetchPage(
  url: string,
  kind: "import" | "refresh",
  carId?: string,
): Promise<FetchedPage> {
  let response: Response;
  try {
    response = await fetch(`${BASE}/api/fetch?url=${encodeURIComponent(url)}`, {
      headers: { accept: "text/html" },
    });
  } catch {
    throw new ApiError("No se ha podido conectar con el garaje.", {
      code: "network",
      status: 0,
    });
  }

  if (response.status === 409) {
    type ErrorBody = { error?: { code?: string; message?: string; hint?: string } };
    let body: ErrorBody | null = null;
    try {
      body = (await response.json()) as ErrorBody;
    } catch {
      // Sin JSON.
    }

    if (body?.error?.code === "hard_block") {
      throw new ApiError(
        body.error.message ?? "La plataforma bloquea la descarga desde el servidor.",
        {
          code: "hard_block",
          status: 409,
          hint: body.error.hint,
        },
      );
    }

    const started = await startChallenge(url, kind, carId)
      .then((result) => result.challenge)
      .catch(() => undefined);

    if (started) {
      throw new ApiError("La plataforma ha pedido una verificación anti-bot.", {
        code: "blocked",
        status: 409,
        challenge: started,
        hint: "Resuelve el captcha en la ventana remota. Continuamos solos al terminar.",
      });
    }

    throw new ApiError(
      "La plataforma ha bloqueado la descarga y no se ha podido abrir la verificación remota.",
      {
        code: "blocked",
        status: 409,
        hint: "Abre el anuncio en Chrome, guarda la página con Ctrl+S y súbela desde «Tengo problemas».",
      },
    );
  }

  if (!response.ok) {
    type ErrorBody = { error?: { code?: string; message?: string; hint?: string } };
    let body: ErrorBody | null = null;
    try {
      body = (await response.json()) as ErrorBody;
    } catch {
      // Sin JSON.
    }
    throw new ApiError(body?.error?.message ?? "No se ha podido descargar el anuncio.", {
      code: body?.error?.code,
      hint: body?.error?.hint,
      status: response.status,
    });
  }

  return {
    html: await response.text(),
    finalUrl: response.headers.get("x-upstream-url") ?? url,
  };
}

/**
 * Archiva las fotos pendientes de una en una para no perder escrituras en D1.
 * Si el usuario cierra la pestaña, quedan pendientes y se pueden reintentar.
 */
export async function archivePending(carId: string): Promise<Car | null> {
  let last: Car | null = null;
  for (let guard = 0; guard < 80; guard += 1) {
    let car: Car;
    try {
      car = await getCar(carId);
    } catch {
      return last;
    }
    last = car;
    const index = car.images.findIndex((image) => image.status === "pending");
    if (index === -1) return car;
    try {
      last = await archiveMedia(carId, index);
    } catch {
      return last;
    }
  }
  return last;
}

export async function importUrl(url: string): Promise<ImportResponse> {
  const page = await fetchPage(url, "import");
  const parsed = await parse(page.html, page.finalUrl || url);
  const result = await saveCar(parsed);
  if (!result.duplicate) void archivePending(result.car.id);
  return result;
}

export async function importHtml(url: string, html: string): Promise<ImportResponse> {
  if (!html || html.length < 500) {
    throw new ApiError("El archivo HTML está vacío o incompleto.", {
      hint: "Abre el anuncio, pulsa Ctrl+S y guarda la página completa.",
      status: 400,
    });
  }

  const module = await import("./parse-listing");
  const target = url.trim() || module.canonicalUrl(html);
  if (!target) {
    throw new ApiError("No se ha podido detectar el enlace del anuncio.", {
      hint: "Pega también la URL del anuncio en el campo de arriba.",
      status: 400,
    });
  }

  const parsed = module.parseListingHtml(html, target);
  const result = await saveCar(parsed);
  if (!result.duplicate) void archivePending(result.car.id);
  return result;
}

export async function refreshCar(id: string): Promise<Car> {
  const car = await getCar(id);
  const page = await fetchPage(car.url, "refresh", id);
  const parsed = await parse(page.html, page.finalUrl || car.url);
  const updated = await refreshParsed(id, parsed);
  void archivePending(id);
  return updated;
}

export async function refreshFromHtml(id: string, url: string, html: string): Promise<Car> {
  const parsed = await parse(html, url);
  const updated = await refreshParsed(id, parsed);
  void archivePending(id);
  return updated;
}

export type AvailabilityCheck =
  | { kind: "active"; checkedAt: string }
  | { kind: "inactive"; checkedAt: string }
  | { kind: "unknown"; reason: "blocked" | "limit" | "network" | "parse" };

/**
 * Comprueba si un anuncio sigue a la venta sin abrir la ventana de captcha:
 * si la plataforma bloquea la petición se devuelve «sin comprobar» y no se
 * toca el estado guardado.
 */
export async function checkCarAvailability(url: string): Promise<AvailabilityCheck> {
  let response: Response;
  try {
    response = await fetch(`${BASE}/api/fetch?url=${encodeURIComponent(url)}`, {
      headers: { accept: "text/html" },
    });
  } catch {
    return { kind: "unknown", reason: "network" };
  }

  if (response.status === 404 || response.status === 410) {
    return { kind: "inactive", checkedAt: new Date().toISOString() };
  }

  if (!response.ok) {
    type ErrorBody = { error?: { code?: string } };
    let body: ErrorBody | null = null;
    try {
      body = (await response.json()) as ErrorBody;
    } catch {
      // Sin JSON.
    }
    if (body?.error?.code === "listing_unavailable") {
      return { kind: "inactive", checkedAt: new Date().toISOString() };
    }
    if (response.status === 429) return { kind: "unknown", reason: "limit" };
    if (response.status === 409) return { kind: "unknown", reason: "blocked" };
    return { kind: "unknown", reason: "network" };
  }

  const checkedAt = new Date().toISOString();
  const html = await response.text();
  try {
    const parsed = await parse(html, response.headers.get("x-upstream-url") ?? url);
    return parsed.isActive === false
      ? { kind: "inactive", checkedAt }
      : { kind: "active", checkedAt };
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === "listing_unavailable") return { kind: "inactive", checkedAt };
    return { kind: "unknown", reason: "parse" };
  }
}

export async function importFromHtml(url: string, html: string): Promise<ImportResponse> {
  const parsed = await parse(html, url);
  const result = await saveCar(parsed);
  if (!result.duplicate) void archivePending(result.car.id);
  return result;
}

export async function retryImages(id: string): Promise<Car> {
  const car = await resetFailedImages(id);
  void archivePending(id);
  return car;
}
