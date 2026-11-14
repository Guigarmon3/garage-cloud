import type { CheerioAPI } from "cheerio";

type LdNode = Record<string, unknown> & { "@type"?: string | string[]; "@graph"?: LdNode[] };

function flatten(value: unknown, out: LdNode[] = []): LdNode[] {
  if (!value) return out;
  if (Array.isArray(value)) {
    for (const item of value) flatten(item, out);
    return out;
  }
  if (typeof value !== "object") return out;
  const node = value as LdNode;
  out.push(node);
  if (Array.isArray(node["@graph"])) {
    for (const child of node["@graph"]) flatten(child, out);
  }
  return out;
}

export function extractJsonLd($: CheerioAPI): LdNode[] {
  const nodes: LdNode[] = [];
  $('script[type="application/ld+json"]').each((_, element) => {
    const raw = $(element).text().trim();
    if (!raw) return;
    try {
      flatten(JSON.parse(raw), nodes);
    } catch {
      // Algunos anuncios incluyen JSON-LD con caracteres sin escapar. Se ignora ese bloque.
    }
  });
  return nodes;
}

export function hasType(node: LdNode, type: string): boolean {
  const types = node["@type"];
  if (Array.isArray(types)) return types.some((item) => item.toLowerCase() === type.toLowerCase());
  return typeof types === "string" && types.toLowerCase() === type.toLowerCase();
}

export function findLd($: CheerioAPI, type: string): LdNode | undefined {
  return extractJsonLd($).find((node) => hasType(node, type));
}

export function ldImages(node: LdNode | undefined): string[] {
  if (!node) return [];
  const image = node.image;
  if (!image) return [];
  if (typeof image === "string") return [image];
  if (Array.isArray(image)) {
    return image
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && "url" in item) return String((item as { url: unknown }).url);
        return undefined;
      })
      .filter((item): item is string => Boolean(item));
  }
  if (typeof image === "object" && "url" in image) return [String((image as { url: unknown }).url)];
  return [];
}

export function ldOffers(node: LdNode | undefined): Record<string, unknown> | undefined {
  if (!node) return undefined;
  const offers = node.offers;
  if (Array.isArray(offers)) return offers[0] as Record<string, unknown> | undefined;
  if (offers && typeof offers === "object") return offers as Record<string, unknown>;
  return undefined;
}

export function ldText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (value && typeof value === "object" && "name" in value) {
    const name = (value as { name: unknown }).name;
    return typeof name === "string" ? name : undefined;
  }
  return undefined;
}

export function ldNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/\./g, "").replace(",", "."));
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  if (value && typeof value === "object" && "value" in value) {
    return ldNumber((value as { value: unknown }).value);
  }
  return undefined;
}
