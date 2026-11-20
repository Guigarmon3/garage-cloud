import * as cheerio from "cheerio";
import type { ParsedCar } from "./types.js";
import { ScrapeError } from "./types.js";
import { findLd, ldImages, ldOffers } from "./jsonld.js";
import {
  cleanText,
  normaliseBrand,
  normaliseLabel,
  normaliseModel,
  parseInteger,
  parsePrice,
  uniqueStrings,
} from "../util.js";

const IGNORED_IMAGE_PARTS = ["/359x269cut/", "/571x429cut/", "/560x421cut/", "favicon", "logo"];

const STRONG_NOISE = [
  /si quieres estar al d[ií]a de nuestras noticias/i,
  /suscr[ií]bete/i,
  /newsletter/i,
  /pol[ií]tica de cookies/i,
  /aviso legal/i,
  /todos los derechos reservados/i,
  /configuraci[oó]n de cookies/i,
];

const WEAK_NOISE = [/carfax/i, /informe de registro/i];

// Página de un anuncio retirado o caducado. Solo se usa cuando no hay datos de
// coche en el HTML, para no confundir una frase suelta con un anuncio caído.
const UNAVAILABLE_PAGE =
  /(?:este|el) anuncio (?:ya no (?:est[aá] disponible|se encuentra disponible)|ha (?:sido )?(?:retirado|eliminado|caducado)|no est[aá] (?:disponible|publicado))|anuncio (?:no disponible|retirado|caducado)/i;

function availabilityFrom(offers: Record<string, unknown> | undefined): boolean | undefined {
  const value = typeof offers?.availability === "string" ? offers.availability : "";
  if (/InStock|LimitedAvailability|PreOrder|Available/i.test(value)) return true;
  if (/OutOfStock|SoldOut|Discontinued|Inactive/i.test(value)) return false;
  return undefined;
}

function looksLikeNoise(text: string | undefined): boolean {
  if (!text) return true;
  const value = text.trim();
  if (value.length < 20) return true;
  if (STRONG_NOISE.some((pattern) => pattern.test(value))) return true;
  return value.length < 260 && WEAK_NOISE.some((pattern) => pattern.test(value));
}

function cleanDescription(raw: string | undefined): string | undefined {
  const text = cleanText(raw);
  if (!text || looksLikeNoise(text)) return undefined;
  return text;
}

function descriptionFrom($: cheerio.CheerioAPI): string | undefined {
  const containers = [
    $("#mt-Detail--new-description-text"),
    $('[data-testid="mt-PanelAdDetails-description"]'),
    $('[class*="commentsContent"]'),
  ];

  for (const container of containers) {
    if (!container.length) continue;
    const paragraphs = container
      .find("p")
      .toArray()
      .map((element) => cleanDescription($(element).text()))
      .filter((text): text is string => Boolean(text));
    if (paragraphs.length) return paragraphs.join("\n\n");
    const text = cleanDescription(container.text());
    if (text) return text;
  }

  const fallback = $('[id*="description" i], [class*="description" i]')
    .toArray()
    .filter((element) => $(element).closest("footer, header, nav").length === 0)
    .map((element) => cleanDescription($(element).text()))
    .filter((text): text is string => Boolean(text && text.length > 60))
    .sort((a, b) => b.length - a.length);
  if (fallback[0]) return fallback[0];
  return cleanDescription($('meta[name="description"]').attr("content"));
}

function sellerFrom(
  $: cheerio.CheerioAPI,
  html: string,
): { seller?: string; sellerType?: "private" | "dealer"; location?: string } {
  const badgeType = (badge: string | undefined): "private" | "dealer" | undefined => {
    if (!badge) return undefined;
    if (/particular|privado/i.test(badge)) return "private";
    if (/profesional|concesionario|dealer/i.test(badge)) return "dealer";
    return undefined;
  };

  const modernBlock = $('[class*="sellerInfo-info"]').first();
  const modernName = cleanText(modernBlock.find("h3").first().text());
  const modernLocation = cleanText(modernBlock.find("p").first().text());

  const legacyBlock = $(".mt-CardUser").first();
  const legacyName =
    cleanText(legacyBlock.find(".mt-CardUser-title h2").first().text()) ??
    cleanText(legacyBlock.find(".mt-CardUser-title").first().text());
  const legacyLocation = cleanText(legacyBlock.find(".mt-CardUser-location").first().text());
  const legacyBadge = cleanText(legacyBlock.find(".sui-AtomTag-label").first().text());
  const legacyAlt = cleanText(legacyBlock.find("img[alt]").first().attr("alt"));

  const avatarName =
    legacyAlt && legacyAlt.length < 60 && !/avatar|imagen|foto|usuario|user|default/i.test(legacyAlt)
      ? legacyAlt
      : undefined;

  const sellerType =
    badgeType(legacyBadge) ??
    (/ct_st=dealer/i.test(html) ? "dealer" : /ct_st=private/i.test(html) ? "private" : undefined);

  const fallback = [$('[data-adv-mt-ui] h3').first().text(), $('[class*="sellerName"]').first().text()]
    .map((text) => cleanText(text))
    .find((text) => text && text.length < 90 && !/tel[eé]fono|contactar|ver n[uú]mero/i.test(text));

  const seller = modernName ?? legacyName ?? avatarName ?? fallback;
  return { seller, sellerType, location: modernLocation ?? legacyLocation };
}

export function parseCochesNet(html: string, url: string, sourceId: string, finalUrl?: string): ParsedCar {
  const $ = cheerio.load(html);
  const car = findLd($, "Car");
  if (!car) {
    if (UNAVAILABLE_PAGE.test(html)) {
      throw new ScrapeError(
        "listing_unavailable",
        "El anuncio ya no está disponible en coches.net.",
        { status: 404 },
      );
    }
    throw new ScrapeError(
      "layout_changed",
      "No se han encontrado los datos del coche en coches.net.",
      { hint: "El anuncio puede haber caducado o la página ha cambiado. Guarda la página y súbela." },
    );
  }

  const title = cleanText(car.name) ?? cleanText($("h1").first().text()) ?? "Coche sin título";
  const brand = normaliseBrand((car.brand as { name?: string } | undefined)?.name);
  const model = normaliseModel(car.model);
  let version: string | undefined;
  if (brand && model) {
    const prefix = `${brand} ${model}`.replace(/\s+/g, " ");
    if (title.toLowerCase().startsWith(prefix.toLowerCase())) {
      version = cleanText(title.slice(prefix.length));
    }
  }

  const offers = ldOffers(car);
  const price = parsePrice(offers?.price) ?? parsePrice($('[class*="Price"]').first().text());

  const engine = (car.vehicleEngine ?? {}) as Record<string, unknown>;
  const power = parseInteger((engine.enginePower as Record<string, unknown> | undefined)?.value);
  const displacement = parsePrice((engine.engineDisplacement as Record<string, unknown> | undefined)?.value);

  const breadcrumb = findLd($, "BreadcrumbList");
  type Crumb = { name?: string; item?: { name?: string } };
  const breadcrumbItems = (breadcrumb?.itemListElement as Crumb[] | undefined) ?? [];
  const lastCrumb = breadcrumbItems.at(-1);
  const breadcrumbLocation =
    cleanText(lastCrumb?.item?.name) ?? cleanText(lastCrumb?.name);

  const baseImages = ldImages(car);
  const firstDirectory = baseImages[0]?.slice(0, baseImages[0].lastIndexOf("/") + 1);
  const extraImages = firstDirectory
    ? uniqueStrings(
        [...html.matchAll(/https:\/\/a\.ccdn\.es\/cnet\/[^"'\s\\<>]+?\.jpg/gi)]
          .map((match) => match[0])
          .filter(
            (candidate) =>
              candidate.startsWith(firstDirectory) &&
              !IGNORED_IMAGE_PARTS.some((part) => candidate.includes(part)),
          ),
      )
    : [];

  const images = uniqueStrings([...baseImages, ...extraImages]).filter(
    (candidate) => !IGNORED_IMAGE_PARTS.some((part) => candidate.includes(part)),
  );

  const description = descriptionFrom($);
  const sellerInfo = sellerFrom($, html);
  const location = sellerInfo.location ?? breadcrumbLocation;

  const attributes: Record<string, string | number> = {};
  if (car.vehicleTransmission) attributes["Cambio"] = normaliseLabel(car.vehicleTransmission) ?? String(car.vehicleTransmission);
  if (car.fuelType) attributes["Combustible"] = normaliseLabel(car.fuelType) ?? String(car.fuelType);
  if (car.bodyType) attributes["Carrocería"] = String(car.bodyType);
  if (car.color) attributes["Color"] = String(car.color);
  if (car.seatingCapacity) attributes["Plazas"] = Number(car.seatingCapacity);

  return {
    source: "cochesnet",
    sourceId,
    url: finalUrl ?? url,
    title,
    brand,
    model,
    version,
    year: parseInteger(car.productionDate ?? car.vehicleModelDate ?? car.modelDate),
    price,
    km: parseInteger((car.mileageFromOdometer as Record<string, unknown> | undefined)?.value),
    fuel: normaliseLabel(car.fuelType),
    transmission: normaliseLabel(car.vehicleTransmission),
    power,
    displacement,
    doors: parseInteger(car.numberOfDoors),
    seats: parseInteger(car.seatingCapacity),
    bodyType: cleanText(car.bodyType),
    color: cleanText(car.color),
    location,
    seller: sellerInfo.seller,
    sellerType: sellerInfo.sellerType ?? "unknown",
    description,
    images,
    attributes,
    isActive: availabilityFrom(offers),
  };
}
