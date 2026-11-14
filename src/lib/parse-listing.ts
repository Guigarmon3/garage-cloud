import * as cheerio from "cheerio";
import { normaliseListingUrl } from "@shared/detect";
import { parseListing } from "@shared/sources";
import type { ParsedCar } from "@shared/sources/types";

export function parseListingHtml(html: string, url: string): ParsedCar {
  const ref = normaliseListingUrl(url);
  return parseListing(html, ref);
}

export function canonicalUrl(html: string): string | null {
  try {
    const $ = cheerio.load(html);
    const canonical = $('link[rel="canonical"]').attr("href");
    const og = $('meta[property="og:url"]').attr("content");
    const value = canonical || og || "";
    return /^https?:\/\/([a-z0-9-]+\.)*(wallapop|coches|milanuncios|autoscout24)\.(com|net|es)\//i.test(value)
      ? value
      : null;
  } catch {
    return null;
  }
}
