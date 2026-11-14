import * as cheerio from "cheerio";
import type { ParsedCar } from "./types.js";
import { ScrapeError } from "./types.js";
import { findLd, ldImages, ldOffers, ldText } from "./jsonld.js";
import {
  cleanText,
  normaliseBrand,
  normaliseLabel,
  parseFirstNumber,
  parseInteger,
  parsePrice,
  uniqueStrings,
} from "../util.js";

interface AdAttribute {
  type?: string;
  value?: string | number;
  valueFormatted?: string;
  fieldFormatted?: string;
}

interface InitialAd {
  id?: string | number;
  title?: string;
  description?: string;
  price?: { cashPrice?: { value?: number } };
  location?: {
    province?: { name?: string };
    city?: { name?: string };
  };
  author?: { userName?: string; name?: string; alias?: string };
  sellerType?: { value?: string; isPrivate?: boolean };
  images?: unknown[];
  url?: string;
  attributes?: AdAttribute[];
  extras?: AdAttribute[];
  publicationDate?: string;
  updateDate?: string;
  stats?: { views?: number; favorites?: number };
}

function parseAssignedJson(scripts: string[], marker: string): unknown | null {
  for (const script of scripts) {
    const markerIndex = script.indexOf(marker);
    if (markerIndex === -1) continue;
    const parseIndex = script.indexOf("JSON.parse(", markerIndex);
    if (parseIndex === -1) continue;
    let cursor = parseIndex + "JSON.parse(".length;
    while (cursor < script.length && /\s/.test(script[cursor])) cursor += 1;
    if (script[cursor] !== '"') continue;

    let end = cursor + 1;
    let escaped = false;
    for (; end < script.length; end += 1) {
      const character = script[end];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (character === "\\") {
        escaped = true;
        continue;
      }
      if (character === '"') break;
    }

    try {
      const literal = script.slice(cursor, end + 1);
      const inner = JSON.parse(literal);
      return typeof inner === "string" ? JSON.parse(inner) : inner;
    } catch {
      continue;
    }
  }
  return null;
}

function baseMediaUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!/^https?:\/\//i.test(value)) {
    return `https://images.milanuncios.com/api/v1/ma-ad-media-pro/images/${value}?rule=hw1200`;
  }
  try {
    const parsed = new URL(value);
    if (/milanuncios\.com$/i.test(parsed.hostname) || parsed.hostname.endsWith(".milanuncios.com")) {
      parsed.search = "?rule=hw1200";
      parsed.hash = "";
      return parsed.toString();
    }
  } catch {
    return value;
  }
  return value;
}

function galleryFromHtml(html: string): string[] {
  const ids = [...html.matchAll(/ma-ad-media-pro\/images\/([a-f0-9-]{36})/gi)].map(
    (match) => match[1],
  );
  return [...new Set(ids)].map((id) => baseMediaUrl(id)!);
}

function collapseRepeatedWords(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (const word of words) {
    if (out.at(-1)?.toLowerCase() !== word.toLowerCase()) out.push(word);
  }
  return cleanText(out.join(" "));
}

const SEAT_WORDS: Record<string, number> = {
  two_seats: 2,
  three_seats: 3,
  four_seats: 4,
  five_seats: 5,
  six_seats: 6,
  seven_seats: 7,
};

function attributeMap(attributes: AdAttribute[] | undefined): Map<string, AdAttribute> {
  const map = new Map<string, AdAttribute>();
  for (const attribute of attributes ?? []) {
    if (attribute?.type) map.set(attribute.type, attribute);
  }
  return map;
}

function attributeNumber(attribute: AdAttribute | undefined): number | undefined {
  if (!attribute) return undefined;
  return parseInteger(attribute.value) ?? parseInteger(attribute.valueFormatted);
}

function titleFrom(brand: string | undefined, model: string | undefined, adTitle: string | undefined,
  ldName: string | undefined, version: string | undefined): string {
  const base = [brand, model].filter(Boolean).join(" ").trim();
  if (base && base.replace(/\s+/g, "").length >= 4) {
    return version ? `${base} ${version}` : base;
  }
  const fromAd = cleanText(adTitle?.replace(/\s*-\s*/g, " "));
  if (fromAd) return fromAd;
  const fromLd = cleanText(ldName?.replace(/\s*-\s*/g, " "));
  if (fromLd) return fromLd;
  return "Coche sin título";
}

export function parseMilanuncios(html: string, url: string, sourceId: string): ParsedCar {
  const $ = cheerio.load(html);
  const vehicle = findLd($, "Vehicle");
  if (!vehicle) {
    const unavailable = /anuncio (no disponible|retirado|caducado)|ya no est[aá] disponible/i.test(html);
    throw new ScrapeError(
      unavailable ? "listing_unavailable" : "layout_changed",
      unavailable
        ? "El anuncio de Milanuncios ya no está disponible."
        : "No se han encontrado los datos del coche en Milanuncios.",
      {
        hint: unavailable
          ? "Puede que se haya vendido. Prueba con otro enlace."
          : "La plataforma puede haber cambiado o estar bloqueando el acceso. Guarda la página con Ctrl+S y súbela.",
      },
    );
  }

  const scripts = $("script")
    .toArray()
    .map((element) => $(element).html() ?? "");
  const initial = parseAssignedJson(scripts, "__INITIAL_PROPS__") as
    | { ad?: InitialAd }
    | null;
  const ad = initial?.ad;

  const attributesByType = attributeMap(ad?.attributes);

  const brand = normaliseBrand(
    ldText(vehicle.brand) ?? attributeMap(ad?.attributes).get("brand")?.value,
  );
  const model = cleanText(vehicle.model);
  const version = cleanText(
    attributesByType.get("version")?.value ?? attributesByType.get("model")?.value,
  );
  const title = titleFrom(
    brand,
    model,
    ad?.title ?? cleanText($('meta[property="og:title"]').attr("content")),
    ldText(vehicle.name),
    version,
  );

  const adDescription = cleanText(
    ad?.description ?? ldText(vehicle.description),
  );
  const description =
    adDescription ??
    cleanText($('meta[name="description"]').attr("content"));

  const offers = ldOffers(vehicle);
  const price =
    parsePrice(ad?.price?.cashPrice?.value) ??
    parsePrice(offers?.price) ??
    parsePrice($('[class*="AdPrice-value"]').first().text());

  const images = uniqueStrings([
    ...(ad?.images ?? []).map(baseMediaUrl),
    ...galleryFromHtml(html),
    ...ldImages(vehicle),
  ].map((value) => (value ? baseMediaUrl(value)! : undefined)));

  const province = cleanText(ad?.location?.province?.name);
  const city = cleanText(ad?.location?.city?.name);
  const location =
    city && province && city !== province
      ? `${city}, ${province}`
      : province ?? city ?? collapseRepeatedWords(cleanText($(".ma-AdLocation").first().text()));

  const seller = cleanText(
    ad?.author?.userName ?? ad?.author?.name ?? ad?.author?.alias,
  );
  const sellerFlag = String(ad?.sellerType?.value ?? "").toLowerCase();
  const sellerType =
    ad?.sellerType?.isPrivate || sellerFlag.includes("private") || sellerFlag.includes("particular")
      ? "private"
      : sellerFlag.includes("professional") || sellerFlag.includes("dealer") || sellerFlag.includes("pro")
        ? "dealer"
        : "unknown";

  const fuelValue = attributesByType.get("fuel")?.value ?? vehicle.fuelType;
  const transmissionValue =
    attributesByType.get("transmission")?.value ?? vehicle.vehicleTransmission;
  const seatsAttribute = attributesByType.get("seats");

  const attributes: Record<string, string | number> = {};
  const label = attributesByType.get("environmentalLabel");
  if (label?.valueFormatted && label.value !== "NO_LABEL") {
    attributes["Etiqueta ambiental"] = String(label.valueFormatted);
  }
  if (ad?.stats?.views !== undefined) attributes["Visitas"] = Number(ad.stats.views);
  if (ad?.stats?.favorites !== undefined) {
    attributes["Favoritos en Milanuncios"] = Number(ad.stats.favorites);
  }
  for (const extra of ad?.extras ?? []) {
    const key = cleanText(extra.fieldFormatted ?? extra.type);
    const value = cleanText(extra.valueFormatted ?? String(extra.value ?? ""));
    if (key && value && !(key in attributes)) attributes[key] = value;
  }

  const publishedAt = cleanText(ad?.publicationDate ?? ad?.updateDate ?? vehicle.datePosted) ??
    (typeof vehicle.datePosted === "string" ? vehicle.datePosted : undefined);

  return {
    source: "milanuncios",
    sourceId,
    url: ad?.url && /^https?:\/\//i.test(ad.url) ? ad.url : url,
    title,
    brand,
    model,
    version,
    year: attributeNumber(attributesByType.get("year")) ?? parseInteger(vehicle.modelDate ?? vehicle.vehicleModelDate),
    price,
    km: attributeNumber(attributesByType.get("kilometers")) ?? parseInteger(vehicle.mileageFromOdometer),
    fuel: normaliseLabel(fuelValue),
    transmission: normaliseLabel(transmissionValue),
    power: attributeNumber(attributesByType.get("hp")) ?? parseFirstNumber(vehicle.vehicleEngine),
    doors: attributeNumber(attributesByType.get("doors")) ?? parseInteger(vehicle.numberOfDoors),
    seats:
      (seatsAttribute ? SEAT_WORDS[String(seatsAttribute.value).toLowerCase()] : undefined) ??
      attributeNumber(seatsAttribute) ??
      parseInteger(vehicle.seatingCapacity),
    bodyType: cleanText(vehicle.bodyType),
    color: cleanText(attributesByType.get("color")?.valueFormatted ?? attributesByType.get("color")?.value ?? vehicle.color),
    location,
    seller,
    sellerType,
    description,
    publishedAt,
    images,
    attributes,
    isActive: !/anuncio (no disponible|retirado|caducado)|ya no est[aá] disponible/i.test(html),
  };
}
