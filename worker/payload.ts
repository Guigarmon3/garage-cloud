import type { ParsedCar } from "../shared/sources/types";
import { ScrapeError } from "../shared/sources/types";
import { normaliseListingUrl } from "../shared/detect";
import { HttpError } from "./errors";
import { isAllowedImageUrl } from "./safe-fetch";

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function number(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value < min || value > max) return undefined;
  return Math.round(value);
}

function optionalUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!isAllowedImageUrl(trimmed)) return undefined;
  return trimmed.length > 2000 ? undefined : trimmed;
}

export function sanitizePatch(input: Record<string, unknown>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};

  if ("status" in input) {
    const status = String(input.status);
    if (!["candidate", "shortlist", "discarded", "bought"].includes(status)) {
      throw new HttpError("invalid_status", "Estado no válido.", { status: 400 });
    }
    patch.status = status;
  }

  if ("notes" in input) {
    patch.notes =
      typeof input.notes === "string" && input.notes.trim()
        ? input.notes.trim().slice(0, 4000)
        : null;
  }

  // El título es obligatorio: la columna es NOT NULL y la ficha siempre necesita uno.
  if ("title" in input) {
    const title = text(input.title, 300);
    if (!title || title.length < 3) {
      throw new HttpError("invalid_title", "El título debe tener al menos 3 caracteres.", {
        status: 400,
      });
    }
    patch.title = title;
  }

  // La disponibilidad la escribe la comprobación de anuncios, no el editor.
  if ("isActive" in input) {
    if (typeof input.isActive !== "boolean") {
      throw new HttpError("invalid_availability", "El estado del anuncio no es válido.", {
        status: 400,
      });
    }
    patch.isActive = input.isActive;
  }

  if ("lastCheckedAt" in input) {
    if (input.lastCheckedAt === null) {
      patch.lastCheckedAt = null;
    } else {
      const date = typeof input.lastCheckedAt === "string" ? new Date(input.lastCheckedAt) : null;
      if (!date || Number.isNaN(date.getTime())) {
        throw new HttpError("invalid_date", "La fecha de comprobación no es válida.", {
          status: 400,
        });
      }
      patch.lastCheckedAt = date.toISOString();
    }
  }

  const stringFields: Record<string, number> = {
    brand: 80,
    model: 80,
    version: 160,
    fuel: 40,
    transmission: 40,
    bodyType: 60,
    color: 60,
    location: 120,
    seller: 120,
    description: 8000,
    negoPitch: 1200,
    negoWhy: 1200,
    valNote: 2000,
    topPickWhy: 4000,
  };
  for (const [field, max] of Object.entries(stringFields)) {
    if (!(field in input)) continue;
    patch[field] = text(input[field], max) ?? null;
  }

  const numberFields: Record<string, { min: number; max: number; label: string }> = {
    year: { min: 1900, max: 2100, label: "El año" },
    price: { min: 0, max: 100_000_000, label: "El precio" },
    km: { min: 0, max: 3_000_000, label: "Los kilómetros" },
    power: { min: 0, max: 3000, label: "La potencia" },
    displacement: { min: 0, max: 20_000, label: "La cilindrada" },
    doors: { min: 0, max: 9, label: "Las puertas" },
    seats: { min: 0, max: 99, label: "Las plazas" },
    negoAsk: { min: 0, max: 100_000_000, label: "El precio que pide" },
    negoOffer: { min: 0, max: 100_000_000, label: "Tu oferta" },
    negoMax: { min: 0, max: 100_000_000, label: "Tu precio máximo" },
    negoStep: { min: 0, max: 100_000_000, label: "La segunda oferta" },
    valValue: { min: 0, max: 100_000_000, label: "El valor de mercado" },
    valFloor: { min: 0, max: 100_000_000, label: "El suelo" },
    valCheck: { min: 0, max: 100_000_000, label: "La comprobación" },
  };
  for (const [field, spec] of Object.entries(numberFields)) {
    if (!(field in input)) continue;
    // null o cadena vacía significa «borrar el dato»; cualquier otra cosa debe ser un número válido.
    if (input[field] === null || input[field] === "") {
      patch[field] = null;
      continue;
    }
    const parsed = number(input[field], spec.min, spec.max);
    if (parsed === undefined) {
      throw new HttpError("invalid_number", `${spec.label} no es válido.`, { status: 400 });
    }
    patch[field] = parsed;
  }

  if ("sellerType" in input) {
    patch.sellerType =
      input.sellerType === "private" || input.sellerType === "dealer"
        ? input.sellerType
        : "unknown";
  }

  if ("topPick" in input) {
    if (typeof input.topPick !== "boolean") {
      throw new HttpError("invalid_top_pick", "El valor de «mi elección» no es válido.", {
        status: 400,
      });
    }
    patch.topPick = input.topPick;
  }

  return patch;
}

export function sanitizeParsed(input: unknown): ParsedCar {
  if (!input || typeof input !== "object") {
    throw new HttpError("invalid_payload", "Faltan los datos del anuncio.", { status: 400 });
  }
  const raw = input as Record<string, unknown>;

  let ref: ReturnType<typeof normaliseListingUrl>;
  try {
    ref = normaliseListingUrl(String(raw.url ?? ""));
  } catch (error) {
    if (error instanceof ScrapeError) {
      throw new HttpError(error.code, error.message, { status: 400, hint: error.hint });
    }
    throw new HttpError("invalid_url", "El enlace del anuncio no es válido.", { status: 400 });
  }

  const source = ref.source;
  const title = text(raw.title, 300);
  if (!title || title.length < 3) {
    throw new HttpError("invalid_title", "El anuncio no tiene un título válido.", { status: 400 });
  }

  const images = Array.isArray(raw.images)
    ? [...new Set(raw.images.map(optionalUrl).filter((url): url is string => Boolean(url)))].slice(0, 40)
    : [];

  const attributes: Record<string, string | number> = {};
  if (raw.attributes && typeof raw.attributes === "object") {
    let count = 0;
    for (const [key, value] of Object.entries(raw.attributes as Record<string, unknown>)) {
      if (count >= 60) break;
      if (typeof value !== "string" && typeof value !== "number") continue;
      attributes[key.slice(0, 80)] =
        typeof value === "string" ? value.slice(0, 500) : value;
      count += 1;
    }
  }

  const sellerType =
    raw.sellerType === "private" || raw.sellerType === "dealer" ? raw.sellerType : "unknown";

  return {
    source,
    sourceId: ref.sourceId,
    url: ref.url,
    title,
    brand: text(raw.brand, 80),
    model: text(raw.model, 80),
    version: text(raw.version, 160),
    year: number(raw.year, 1900, 2100),
    price: number(raw.price, 0, 100_000_000),
    km: number(raw.km, 0, 3_000_000),
    fuel: text(raw.fuel, 40),
    transmission: text(raw.transmission, 40),
    power: number(raw.power, 0, 3000),
    displacement: number(raw.displacement, 0, 20_000),
    doors: number(raw.doors, 0, 9),
    seats: number(raw.seats, 0, 99),
    bodyType: text(raw.bodyType, 60),
    color: text(raw.color, 60),
    location: text(raw.location, 120),
    seller: text(raw.seller, 120),
    sellerType,
    description: text(raw.description, 8000),
    publishedAt: text(raw.publishedAt, 40),
    images,
    attributes,
    isActive: raw.isActive !== false,
  };
}
