import * as cheerio from "cheerio";
import type { ParsedCar } from "./types.js";
import { ScrapeError } from "./types.js";
import { cleanText, parseFirstNumber, parseInteger } from "../util.js";

type Attribute = { value?: string | number; title?: string; text?: string } | undefined;

function attributeValue(attribute: Attribute): string | undefined {
  if (!attribute) return undefined;
  return cleanText(attribute.text) ?? cleanText(String(attribute.value ?? ""));
}

function attributeNumber(attribute: Attribute): number | undefined {
  if (!attribute) return undefined;
  return parseInteger(attribute.value) ?? parseInteger(attribute.text);
}

function imageUrl(image: unknown): string | undefined {
  if (typeof image === "string") return image;
  if (!image || typeof image !== "object") return undefined;
  const urls = (image as { urls?: Record<string, string> }).urls;
  if (urls) return urls.big ?? urls.medium ?? urls.small;
  return undefined;
}

export function parseWallapop(html: string, url: string, sourceId: string): ParsedCar {
  const $ = cheerio.load(html);
  const raw = $("#__NEXT_DATA__").text().trim();
  if (!raw) {
    throw new ScrapeError(
      "layout_changed",
      "Wallapop no ha devuelto los datos del anuncio.",
      { hint: "El anuncio puede estar retirado. Abre el enlace y comprueba que sigue disponible." },
    );
  }

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new ScrapeError("parse_error", "No se ha podido leer la respuesta de Wallapop.");
  }

  const pageProps = (data as { props?: { pageProps?: Record<string, unknown> } }).props?.pageProps;
  const item = pageProps?.item as Record<string, unknown> | undefined;
  if (!item) {
    const message = (pageProps as { error?: { message?: string } } | undefined)?.error?.message;
    throw new ScrapeError(
      "listing_unavailable",
      message ? `Wallapop: ${message}` : "El anuncio de Wallapop no está disponible.",
      { hint: "Puede que se haya vendido o retirado. Prueba con otro enlace." },
    );
  }

  const titleObject = item.title as { original?: string } | string | undefined;
  const descriptionObject = item.description as { original?: string } | string | undefined;
  const title =
    cleanText(typeof titleObject === "string" ? titleObject : titleObject?.original) ??
    cleanText($("h1").first().text()) ??
    "Coche sin título";
  const description = cleanText(
    typeof descriptionObject === "string" ? descriptionObject : descriptionObject?.original,
  );

  const typeAttributes = (item.typeAttributes ?? {}) as Record<string, Attribute>;
  const carInfo = (item.carInfo ?? {}) as Record<string, { text?: string; value?: string | number } | undefined>;

  const priceCash = (item.price as { cash?: { amount?: number } } | undefined)?.cash?.amount;
  const flags = (item.flags ?? {}) as { sold?: boolean; expired?: boolean; reserved?: boolean };
  const location = item.location as
    | { city?: string; postalCode?: string; countryCode?: string }
    | undefined;
  const seller = pageProps?.itemSeller as
    | { microName?: string; name?: string; type?: string; sellerType?: string }
    | undefined;

  const brand = cleanText(item.brand as string) ?? cleanText(typeAttributes.brand?.value as string);
  const model = cleanText(item.model as string) ?? cleanText(typeAttributes.model?.value as string);
  const version = attributeValue(typeAttributes.version) ?? cleanText(carInfo.version?.text);

  const images = (Array.isArray(item.images) ? item.images : [])
    .map(imageUrl)
    .filter((value): value is string => Boolean(value));

  const fuel =
    attributeValue(typeAttributes.engine) ??
    cleanText(carInfo.engine?.text as string);
  const transmission =
    attributeValue(typeAttributes.gear_box) ??
    cleanText(carInfo.gearBox?.text as string);
  const bodyType =
    attributeValue(typeAttributes.body_type) ??
    cleanText(carInfo.bodyType?.text as string);
  const color =
    cleanText(carInfo.color?.text as string) ??
    cleanText(typeAttributes.color?.value as string);

  const attributes: Record<string, string | number> = {};
  const eco = attributeValue(typeAttributes.eco_label);
  if (eco) attributes["Etiqueta ambiental"] = eco;
  if (item.views !== undefined) attributes["Visitas"] = Number(item.views);
  if (item.favorites !== undefined) attributes["Favoritos en Wallapop"] = Number(item.favorites);
  if (seller?.type) attributes["Tipo de vendedor"] = seller.type === "professional" ? "Profesional" : "Particular";
  const shipping = item.shipping as { isItemShippable?: boolean } | undefined;
  if (shipping?.isItemShippable) attributes["Envío"] = "Disponible";

  const publishedAt =
    typeof item.modifiedDate === "number" ? new Date(item.modifiedDate).toISOString() : undefined;

  return {
    source: "wallapop",
    sourceId,
    url,
    title,
    brand,
    model,
    version,
    year: attributeNumber(typeAttributes.year) ?? parseInteger(carInfo.year?.value),
    price: priceCash ?? parseInteger((item.price as { cash?: { amount?: number } })?.cash?.amount),
    km: attributeNumber(typeAttributes.km) ?? parseInteger(carInfo.km?.value),
    fuel,
    transmission,
    power: parseFirstNumber(attributeValue(typeAttributes.horse_power)) ?? parseInteger(carInfo.horsePower?.value),
    doors: attributeNumber(typeAttributes.doors) ?? parseInteger(carInfo.doors?.value),
    seats: attributeNumber(typeAttributes.seats) ?? parseInteger(carInfo.seats?.value),
    bodyType,
    color,
    location: cleanText(location?.city),
    seller: cleanText(seller?.microName ?? seller?.name),
    sellerType:
      seller?.type === "professional" || seller?.sellerType === "Official Dealership"
        ? "dealer"
        : seller?.type === "individual"
          ? "private"
          : "unknown",
    description,
    publishedAt,
    images,
    attributes,
    isActive: !flags.sold && !flags.expired,
  };
}
