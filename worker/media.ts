import type { Car, CarImage, Source } from "../shared/types";
import { getCar, updateCar } from "./db";
import type { Env } from "./env";
import { HttpError } from "./errors";
import { DESKTOP_UA, refererFor } from "./http";
import { fetchWithAllowlist, isAllowedImageUrl } from "./safe-fetch";

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const IMAGE_TIMEOUT_MS = 20_000;

const EXTENSIONS: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/avif": "avif",
  "image/gif": "gif",
};

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function markImageFailed(
  env: Env,
  userId: string,
  car: Car,
  index: number,
  image: CarImage,
  message: string,
): Promise<Car | undefined> {
  const images = [...car.images];
  images[index] = { ...image, status: "failed" };
  return updateCar(env, userId, car.id, {
    images,
    archiving: images.some((entry) => entry.status === "pending"),
    lastError: message,
  });
}

export async function archiveImage(
  env: Env,
  userId: string,
  carId: string,
  index: number,
): Promise<Car> {
  const car = await getCar(env, userId, carId);
  if (!car) throw new HttpError("not_found", "Ese coche no existe.", { status: 404 });
  const image = car.images[index];
  if (!image) throw new HttpError("not_found", "Esa foto no existe.", { status: 404 });
  if (image.status === "ready") return car;

  const source: Source = car.source;
  if (!isAllowedImageUrl(image.remote)) {
    const updated = await markImageFailed(
      env,
      userId,
      car,
      index,
      image,
      "La foto apunta a un servidor no permitido.",
    );
    if (updated) return updated;
    throw new HttpError("image_host", "Ese servidor de fotos no está permitido.", {
      status: 400,
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchWithAllowlist(
      image.remote,
      {
        headers: {
          "user-agent": DESKTOP_UA,
          accept: "image/webp,image/*;q=0.8",
          "accept-language": "es-ES,es;q=0.9",
          referer: refererFor(source),
        },
        signal: controller.signal,
      },
      isAllowedImageUrl,
    );
  } catch {
    const updated = await markImageFailed(
      env,
      userId,
      car,
      index,
      image,
      `No se ha podido descargar la foto ${index + 1}.`,
    );
    if (updated) return updated;
    throw new HttpError("image_network", "No se ha podido descargar la foto.", { status: 502 });
  } finally {
    clearTimeout(timeout);
  }

  const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim();
  const declaredSize = Number(response.headers.get("content-length") ?? 0);
  if (!response.ok || !contentType.startsWith("image/")) {
    const updated = await markImageFailed(
      env,
      userId,
      car,
      index,
      image,
      `No se ha podido descargar la foto ${index + 1} (HTTP ${response.status}).`,
    );
    if (updated) return updated;
    throw new HttpError("image_failed", "No se ha podido archivar la foto.", { status: 502 });
  }
  if (Number.isFinite(declaredSize) && declaredSize > MAX_IMAGE_BYTES) {
    const updated = await markImageFailed(
      env,
      userId,
      car,
      index,
      image,
      `La foto ${index + 1} supera el tamaño máximo permitido.`,
    );
    if (updated) return updated;
    throw new HttpError("image_too_large", "La foto es demasiado grande.", { status: 413 });
  }

  const buffer = await response.arrayBuffer();
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new HttpError("image_too_large", "La foto es demasiado grande.", { status: 413 });
  }

  const extension = EXTENSIONS[contentType] ?? "bin";
  const digest = hex(await crypto.subtle.digest("SHA-256", buffer)).slice(0, 24);
  const key = `img/${carId}/${digest}.${extension}`;

  await env.MEDIA.put(key, buffer, {
    metadata: { contentType },
  });

  const local = {
    w400: `${env.APP_BASE}/media/${key}`,
    w800: `${env.APP_BASE}/media/${key}`,
    w1800: `${env.APP_BASE}/media/${key}`,
  };

  const images = [...car.images];
  images[index] = { ...image, local, status: "ready" };

  const updated = await updateCar(env, userId, carId, {
    images,
    archiving: images.some((entry) => entry.status === "pending"),
    lastSyncedAt: new Date().toISOString(),
  });
  if (!updated) throw new HttpError("not_found", "Ese coche no existe.", { status: 404 });
  return updated;
}

export async function serveMedia(env: Env, userId: string, key: string): Promise<Response> {
  const parts = key.split("/");
  if (
    parts.length !== 3 ||
    parts[0] !== "img" ||
    !parts[1] ||
    !parts[2] ||
    key.includes("..")
  ) {
    return new Response("No encontrado", { status: 404 });
  }

  // Nunca servir una foto sin comprobar que el coche es de quien la pide.
  const car = await getCar(env, userId, parts[1]);
  if (!car) return new Response("No encontrado", { status: 404 });

  const stored = await env.MEDIA.getWithMetadata<{ contentType?: string }>(key, "arrayBuffer");
  if (!stored.value) return new Response("No encontrado", { status: 404 });

  return new Response(stored.value, {
    headers: {
      "content-type": stored.metadata?.contentType ?? "application/octet-stream",
      "cache-control": "private, max-age=31536000, immutable",
      vary: "cookie",
      etag: `"${key}"`,
    },
  });
}

export async function deleteCarMedia(env: Env, carId: string): Promise<void> {
  const prefix = `img/${carId}/`;
  let cursor: string | undefined;
  do {
    const page = await env.MEDIA.list({ prefix, cursor, limit: 500 });
    const keys = page.keys.map((entry) => entry.name);
    if (keys.length) await Promise.all(keys.map((name) => env.MEDIA.delete(name)));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
}
