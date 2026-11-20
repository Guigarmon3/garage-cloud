import type {
  Car,
  CarImage,
  CarListItem,
  CarStatus,
  PricePoint,
  Source,
  Stats,
} from "../shared/types";
import type { ParsedCar } from "../shared/sources/types";
import type { Env } from "./env";

interface CarRow {
  id: string;
  user_id: string | null;
  source: string;
  source_id: string;
  url: string;
  title: string;
  brand: string | null;
  model: string | null;
  version: string | null;
  year: number | null;
  price: number | null;
  km: number | null;
  fuel: string | null;
  transmission: string | null;
  power: number | null;
  displacement: number | null;
  doors: number | null;
  seats: number | null;
  body_type: string | null;
  color: string | null;
  location: string | null;
  seller: string | null;
  seller_type: string | null;
  description: string | null;
  published_at: string | null;
  status: string;
  notes: string | null;
  nego_ask: number | null;
  nego_offer: number | null;
  nego_max: number | null;
  nego_pitch: string | null;
  nego_why: string | null;
  nego_step: number | null;
  val_value: number | null;
  val_floor: number | null;
  val_check: number | null;
  val_note: string | null;
  top_pick: number;
  top_pick_why: string | null;
  images: string;
  attributes: string;
  price_history: string;
  photos_ready: number;
  is_active: number;
  archiving: number;
  created_at: string;
  updated_at: string;
  last_synced_at: string | null;
  last_checked_at: string | null;
  last_error: string | null;
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function rowToCar(row: CarRow): Car {
  return {
    id: row.id,
    source: row.source as Source,
    sourceId: row.source_id,
    url: row.url,
    title: row.title,
    brand: row.brand ?? undefined,
    model: row.model ?? undefined,
    version: row.version ?? undefined,
    year: row.year ?? undefined,
    price: row.price ?? undefined,
    km: row.km ?? undefined,
    fuel: row.fuel ?? undefined,
    transmission: row.transmission ?? undefined,
    power: row.power ?? undefined,
    displacement: row.displacement ?? undefined,
    doors: row.doors ?? undefined,
    seats: row.seats ?? undefined,
    bodyType: row.body_type ?? undefined,
    color: row.color ?? undefined,
    location: row.location ?? undefined,
    seller: row.seller ?? undefined,
    sellerType:
      row.seller_type === "private" || row.seller_type === "dealer"
        ? row.seller_type
        : "unknown",
    description: row.description ?? undefined,
    publishedAt: row.published_at ?? undefined,
    status: row.status as CarStatus,
    notes: row.notes ?? undefined,
    negoAsk: row.nego_ask ?? undefined,
    negoOffer: row.nego_offer ?? undefined,
    negoMax: row.nego_max ?? undefined,
    negoPitch: row.nego_pitch ?? undefined,
    negoWhy: row.nego_why ?? undefined,
    negoStep: row.nego_step ?? undefined,
    valValue: row.val_value ?? undefined,
    valFloor: row.val_floor ?? undefined,
    valCheck: row.val_check ?? undefined,
    valNote: row.val_note ?? undefined,
    topPick: Boolean(row.top_pick),
    topPickWhy: row.top_pick_why ?? undefined,
    images: parseJson<CarImage[]>(row.images, []),
    attributes: parseJson<Record<string, string | number>>(row.attributes, {}),
    priceHistory: parseJson<PricePoint[]>(row.price_history, []),
    isActive: Boolean(row.is_active),
    archiving: Boolean(row.archiving),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastSyncedAt: row.last_synced_at ?? undefined,
    lastCheckedAt: row.last_checked_at ?? undefined,
    lastError: row.last_error ?? undefined,
  };
}

function toListItem(car: Car): CarListItem {
  const { description: _description, attributes: _attributes, notes: _notes, ...rest } = car;
  return rest;
}

function readyImages(images: CarImage[]): number {
  return images.filter((image) => image.status === "ready").length;
}

export async function getCar(
  env: Env,
  userId: string,
  id: string,
): Promise<Car | undefined> {
  const row = await env.DB.prepare("SELECT * FROM cars WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .first<CarRow>();
  return row ? rowToCar(row) : undefined;
}

export async function getCarBySource(
  env: Env,
  userId: string,
  source: Source,
  sourceId: string,
): Promise<Car | undefined> {
  const row = await env.DB.prepare(
    "SELECT * FROM cars WHERE user_id = ? AND source = ? AND source_id = ?",
  )
    .bind(userId, source, sourceId)
    .first<CarRow>();
  return row ? rowToCar(row) : undefined;
}

export interface ListOptions {
  q?: string;
  status?: CarStatus | "all";
  source?: Source | "all";
  sort?: "recent" | "price-asc" | "price-desc" | "km-asc" | "year-desc";
  limit?: number;
  offset?: number;
}

export async function listCars(
  env: Env,
  userId: string,
  options: ListOptions = {},
): Promise<{ items: CarListItem[]; total: number }> {
  const where: string[] = ["user_id = ?"];
  const params: Array<string | number> = [userId];

  if (options.status && options.status !== "all") {
    where.push("status = ?");
    params.push(options.status);
  }
  if (options.source && options.source !== "all") {
    where.push("source = ?");
    params.push(options.source);
  }
  if (options.q?.trim()) {
    const like = `%${options.q.trim()}%`;
    where.push(
      "(title LIKE ? OR brand LIKE ? OR model LIKE ? OR version LIKE ? OR location LIKE ? OR description LIKE ?)",
    );
    params.push(like, like, like, like, like, like);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const sortSql =
    options.sort === "price-asc"
      ? "ORDER BY (price IS NULL) ASC, price ASC, created_at DESC"
      : options.sort === "price-desc"
        ? "ORDER BY price DESC, created_at DESC"
        : options.sort === "km-asc"
          ? "ORDER BY (km IS NULL) ASC, km ASC, created_at DESC"
          : options.sort === "year-desc"
            ? "ORDER BY (year IS NULL) ASC, year DESC, created_at DESC"
            : "ORDER BY top_pick DESC, created_at DESC";

  const limit = Math.min(Math.max(options.limit ?? 500, 1), 2000);
  const offset = Math.max(options.offset ?? 0, 0);

  const [totalRow, rows] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS count FROM cars ${whereSql}`)
      .bind(...params)
      .first<{ count: number }>(),
    env.DB.prepare(`SELECT * FROM cars ${whereSql} ${sortSql} LIMIT ? OFFSET ?`)
      .bind(...params, limit, offset)
      .all<CarRow>(),
  ]);

  return {
    items: (rows.results ?? []).map((row) => toListItem(rowToCar(row))),
    total: totalRow?.count ?? 0,
  };
}

export interface InsertResult {
  car: Car;
  duplicate: boolean;
}

export async function insertParsed(
  env: Env,
  userId: string,
  parsed: ParsedCar,
): Promise<InsertResult> {
  const existing = await getCarBySource(env, userId, parsed.source, parsed.sourceId);
  if (existing) return { car: existing, duplicate: true };

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const images: CarImage[] = parsed.images.map((remote, index) => ({
    id: `${parsed.sourceId}-${index}`,
    remote,
    status: "pending",
  }));
  const priceHistory: PricePoint[] = parsed.price ? [{ price: parsed.price, at: now }] : [];

  await env.DB.prepare(
    `INSERT INTO cars (
      id, user_id, source, source_id, url, title, brand, model, version, year, price, km,
      fuel, transmission, power, displacement, doors, seats, body_type, color,
      location, seller, seller_type, description, published_at, status, notes,
      images, attributes, price_history, photos_ready, is_active, archiving,
      created_at, updated_at, last_synced_at, last_error
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, 'candidate', NULL,
      ?, ?, ?, 0, ?, ?,
      ?, ?, NULL, NULL
    )`,
  )
    .bind(
      id,
      userId,
      parsed.source,
      parsed.sourceId,
      parsed.url,
      parsed.title,
      parsed.brand ?? null,
      parsed.model ?? null,
      parsed.version ?? null,
      parsed.year ?? null,
      parsed.price ?? null,
      parsed.km ?? null,
      parsed.fuel ?? null,
      parsed.transmission ?? null,
      parsed.power ?? null,
      parsed.displacement ?? null,
      parsed.doors ?? null,
      parsed.seats ?? null,
      parsed.bodyType ?? null,
      parsed.color ?? null,
      parsed.location ?? null,
      parsed.seller ?? null,
      parsed.sellerType ?? "unknown",
      parsed.description ?? null,
      parsed.publishedAt ?? null,
      JSON.stringify(images),
      JSON.stringify(parsed.attributes ?? {}),
      JSON.stringify(priceHistory),
      parsed.isActive === false ? 0 : 1,
      images.length ? 1 : 0,
      now,
      now,
    )
    .run();

  const car = await getCar(env, userId, id);
  if (!car) throw new Error("No se ha podido leer el coche recién guardado.");
  return { car, duplicate: false };
}

const UPDATABLE_COLUMNS: Record<string, string> = {
  status: "status",
  notes: "notes",
  negoAsk: "nego_ask",
  negoOffer: "nego_offer",
  negoMax: "nego_max",
  negoPitch: "nego_pitch",
  negoWhy: "nego_why",
  negoStep: "nego_step",
  valValue: "val_value",
  valFloor: "val_floor",
  valCheck: "val_check",
  valNote: "val_note",
  topPick: "top_pick",
  topPickWhy: "top_pick_why",
  title: "title",
  brand: "brand",
  model: "model",
  version: "version",
  year: "year",
  price: "price",
  km: "km",
  fuel: "fuel",
  transmission: "transmission",
  power: "power",
  displacement: "displacement",
  doors: "doors",
  seats: "seats",
  bodyType: "body_type",
  color: "color",
  location: "location",
  seller: "seller",
  sellerType: "seller_type",
  description: "description",
  publishedAt: "published_at",
  images: "images",
  attributes: "attributes",
  priceHistory: "price_history",
  isActive: "is_active",
  archiving: "archiving",
  lastSyncedAt: "last_synced_at",
  lastCheckedAt: "last_checked_at",
  lastError: "last_error",
};

export async function updateCar(
  env: Env,
  userId: string,
  id: string,
  patch: Record<string, unknown>,
): Promise<Car | undefined> {
  const sets: string[] = [];
  const values: Array<string | number | null> = [];

  for (const [key, value] of Object.entries(patch)) {
    const column = UPDATABLE_COLUMNS[key];
    if (!column) continue;
    let stored: string | number | null;
    if (value === undefined) stored = null;
    else if (key === "images" || key === "attributes" || key === "priceHistory")
      stored = JSON.stringify(value);
    else if (typeof value === "boolean") stored = value ? 1 : 0;
    else stored = value as string | number | null;
    sets.push(`${column} = ?`);
    values.push(stored);
  }

  if (!sets.length) return getCar(env, userId, id);

  if (Array.isArray(patch.images)) {
    sets.push("photos_ready = ?");
    values.push(readyImages(patch.images as CarImage[]));
  }

  sets.push("updated_at = ?");
  values.push(new Date().toISOString());
  values.push(id, userId);

  await env.DB.prepare(`UPDATE cars SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`)
    .bind(...values)
    .run();

  // Solo hay un #1 por usuario: al marcar uno, se desmarca el anterior.
  if (patch.topPick === true) {
    await env.DB.prepare("UPDATE cars SET top_pick = 0 WHERE user_id = ? AND id <> ?")
      .bind(userId, id)
      .run();
  }

  return getCar(env, userId, id);
}

export async function appendPrice(
  env: Env,
  userId: string,
  id: string,
  price: number,
): Promise<Car | undefined> {
  const car = await getCar(env, userId, id);
  if (!car) return undefined;
  const history = car.priceHistory ?? [];
  if (history.at(-1)?.price === price) return car;
  return updateCar(env, userId, id, {
    price,
    priceHistory: [...history, { price, at: new Date().toISOString() }],
  });
}

export async function deleteCar(env: Env, userId: string, id: string): Promise<boolean> {
  const result = await env.DB.prepare("DELETE FROM cars WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .run();
  return Number(result.meta.changes ?? 0) > 0;
}

export async function stats(env: Env, userId: string): Promise<Stats> {
  const [total, shortlist, average, sources, last, photos] = await env.DB.batch<{
    [key: string]: unknown;
  }>([
    env.DB.prepare("SELECT COUNT(*) AS count FROM cars WHERE user_id = ?").bind(userId),
    env.DB.prepare("SELECT COUNT(*) AS count FROM cars WHERE user_id = ? AND status = 'shortlist'").bind(
      userId,
    ),
    env.DB.prepare("SELECT AVG(price) AS value FROM cars WHERE user_id = ? AND price IS NOT NULL").bind(
      userId,
    ),
    env.DB.prepare("SELECT source, COUNT(*) AS count FROM cars WHERE user_id = ? GROUP BY source").bind(
      userId,
    ),
    env.DB.prepare("SELECT MAX(created_at) AS value FROM cars WHERE user_id = ?").bind(userId),
    env.DB.prepare(
      "SELECT COALESCE(SUM(photos_ready), 0) AS count FROM cars WHERE user_id = ?",
    ).bind(userId),
  ]);

  const bySource: Record<Source, number> = {
    wallapop: 0,
    cochesnet: 0,
    milanuncios: 0,
    autoscout24: 0,
  };
  for (const row of sources.results ?? []) {
    const source = row.source as Source;
    if (source in bySource) bySource[source] = Number(row.count ?? 0);
  }

  const averageValue = average.results?.[0]?.value;
  return {
    total: Number(total.results?.[0]?.count ?? 0),
    shortlist: Number(shortlist.results?.[0]?.count ?? 0),
    archivedPhotos: Number(photos.results?.[0]?.count ?? 0),
    averagePrice: typeof averageValue === "number" ? Math.round(averageValue) : null,
    bySource,
    lastImportAt: (last.results?.[0]?.value as string | null) ?? null,
  };
}

export async function exportAll(env: Env, userId: string): Promise<Car[]> {
  const rows = await env.DB.prepare(
    "SELECT * FROM cars WHERE user_id = ? ORDER BY created_at DESC",
  )
    .bind(userId)
    .all<CarRow>();
  return (rows.results ?? []).map(rowToCar);
}
