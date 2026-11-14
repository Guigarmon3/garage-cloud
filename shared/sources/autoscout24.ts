import * as cheerio from "cheerio";
import type { ParsedCar } from "./types.js";
import { ScrapeError } from "./types.js";
import {
  cleanText,
  normaliseBrand,
  normaliseLabel,
  normaliseModel,
  parseInteger,
  parsePrice,
  uniqueStrings,
} from "../util.js";

type Json = Record<string, unknown>;

function object(value: unknown): Json | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : undefined;
}

function string(value: unknown): string | undefined {
  return cleanText(value);
}

function number(value: unknown): number | undefined {
  return parseInteger(value);
}

/** AutoScout24 publica la ficha completa dentro de `__NEXT_DATA__`. */
function readListing(html: string): Json | undefined {
  const $ = cheerio.load(html);
  const raw = $("#__NEXT_DATA__").text().trim();
  if (!raw) return undefined;
  try {
    const data = JSON.parse(raw) as Json;
    return object(object(object(data.props)?.pageProps)?.listingDetails);
  } catch {
    return undefined;
  }
}

function imageUrl(value: unknown): string | undefined {
  const raw = typeof value === "string" ? value : string(object(value)?.url);
  if (!raw) return undefined;
  if (!/^https?:\/\//i.test(raw)) return undefined;
  return raw
    .replace(/^http:/i, "https:")
    .replace(/\/(?:\d+)x(?:\d+)\.(?:webp|jpg|jpeg|png)$/i, "/1920x1440.webp");
}

function vehicleTitle(details: Json, vehicle: Json): string {
  const direct = string(details.title);
  if (direct) return direct;
  const make = string(vehicle.make);
  const model = string(vehicle.model);
  return cleanText([make, model].filter(Boolean).join(" ")) ?? "Coche sin título";
}

export function parseAutoScout24(
  html: string,
  url: string,
  sourceId: string,
  finalUrl?: string,
): ParsedCar {
  const details = readListing(html);
  if (!details) {
    throw new ScrapeError(
      "layout_changed",
      "No se han encontrado los datos del coche en AutoScout24.",
      { hint: "El anuncio puede haber caducado o la página ha cambiado. Guarda la página y súbela." },
    );
  }

  const vehicle = object(details.vehicle) ?? {};
  const location = object(details.location) ?? {};
  const seller = object(details.seller) ?? {};
  const prices = object(object(details.prices)?.public) ?? {};

  const consumption = object(vehicle.fuelConsumptionCombined);
  const fuel = object(vehicle.fuelCategory);
  const registration = string(vehicle.firstRegistrationDateRaw) ?? string(vehicle.firstRegistrationDate);

  const city = string(location.city);
  const zip = string(location.zip);

  const attributes: Record<string, string | number> = {};
  const gears = number(vehicle.gears);
  const transmission = normaliseLabel(vehicle.transmissionType);
  if (transmission) attributes["Cambio"] = gears ? `${transmission} (${gears} vel.)` : transmission;
  const fuelText = string(fuel?.formatted) ?? normaliseLabel(vehicle.fuelCategory);
  if (fuelText) attributes["Combustible"] = fuelText;
  const bodyType = string(vehicle.bodyType);
  if (bodyType) attributes["Carrocería"] = bodyType;
  const color = string(vehicle.bodyColor);
  if (color) attributes["Color"] = color;
  const paint = string(vehicle.paintType);
  if (paint) attributes["Pintura"] = paint;
  const upholstery = string(vehicle.upholstery);
  if (upholstery) attributes["Tapicería"] = upholstery;
  const upholsteryColor = string(vehicle.upholsteryColor);
  if (upholsteryColor) attributes["Color interior"] = upholsteryColor;
  const power = number(vehicle.rawPowerInHp) ?? parseInteger(vehicle.powerInHp);
  const displacement = number(vehicle.rawDisplacementInCCM) ?? parseInteger(vehicle.displacementInCCM);
  const consumptionValue = typeof consumption?.raw === "number" ? consumption.raw : undefined;
  if (consumptionValue) attributes["Consumo"] = `${String(consumptionValue).replace(".", ",")} l/100 km`;
  const phone = string(object(Array.isArray(seller.phones) ? seller.phones[0] : undefined)?.formattedNumber);
  if (phone) attributes["Teléfono"] = phone;

  const imageList = Array.isArray(details.images) ? details.images : [];
  const images = uniqueStrings(imageList.map(imageUrl));

  return {
    source: "autoscout24",
    sourceId,
    url: finalUrl ?? url,
    title: vehicleTitle(details, vehicle),
    brand: normaliseBrand(vehicle.make),
    model: normaliseModel(vehicle.model),
    version: string(vehicle.modelVersionInput) ?? string(vehicle.motorTypeName),
    year: registration ? parseInteger(registration.slice(0, 4)) : undefined,
    price: number(prices.priceRaw) ?? parsePrice(prices.price),
    km: number(vehicle.mileageInKmRaw) ?? parseInteger(vehicle.mileageInKm),
    fuel: fuelText,
    transmission,
    power,
    displacement,
    doors: number(vehicle.numberOfDoors),
    seats: number(vehicle.numberOfSeats),
    bodyType,
    color,
    location: cleanText([city, zip].filter(Boolean).join(" · ")),
    seller:
      string(seller.companyName) ??
      string(seller.contactName) ??
      (seller.isDealer === true ? "Profesional" : seller.isDealer === false ? "Particular" : undefined),
    sellerType: seller.isDealer === true ? "dealer" : seller.isDealer === false ? "private" : "unknown",
    description: string(details.description),
    publishedAt: string(details.createdTimestampWithOffset),
    images,
    attributes,
    isActive: details.status !== "Inactive",
  };
}
