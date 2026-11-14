import type { Source } from "./types.js";
import { ScrapeError } from "./sources/types.js";
import { slugId } from "./util.js";

export interface ListingRef {
  source: Source;
  url: string;
  sourceId: string;
}

const ALLOWED_HOSTS: Array<{ suffix: string; source: Source }> = [
  { suffix: "wallapop.com", source: "wallapop" },
  { suffix: "coches.net", source: "cochesnet" },
  { suffix: "milanuncios.com", source: "milanuncios" },
  { suffix: "autoscout24.es", source: "autoscout24" },
];

function hostMatches(hostname: string, suffix: string): boolean {
  return hostname === suffix || hostname.endsWith(`.${suffix}`);
}

export function detectSource(input: string): Source | null {
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  return ALLOWED_HOSTS.find(({ suffix }) => hostMatches(parsed.hostname, suffix))?.source ?? null;
}

export function isSupportedUrl(input: string): boolean {
  return detectSource(input) !== null;
}

export function normaliseListingUrl(input: string): ListingRef {
  const raw = input.trim();
  const source = detectSource(raw);
  if (!source) {
    throw new ScrapeError(
      "unsupported_url",
      "Ese enlace no es de Wallapop, coches.net, Milanuncios o AutoScout24.",
      { hint: "Copia la URL completa del anuncio desde la barra del navegador.", status: 400 },
    );
  }

  const url = new URL(raw);
  url.hash = "";
  url.username = "";
  url.password = "";

  if (source === "wallapop") {
    url.protocol = "https:";
    url.hostname = "www.wallapop.com";
    url.search = "";
  } else if (source === "cochesnet") {
    url.protocol = "https:";
    url.hostname = "www.coches.net";
    url.search = "";
  } else if (source === "autoscout24") {
    url.protocol = "https:";
    url.hostname = "www.autoscout24.es";
    url.search = "";
  } else {
    url.protocol = "https:";
    url.hostname = "www.milanuncios.com";
    url.search = "";
  }

  const path = url.pathname.replace(/\/+$/, "");
  const sourceId =
    source === "cochesnet"
      ? slugId(path, [/[-/](\d{6,})-covo\.aspx$/i, /[-/](\d{6,})\.aspx$/i])
      : source === "milanuncios"
        ? slugId(path, [/[-/](\d{6,})\.htm$/i])
        : source === "autoscout24"
          ? slugId(path, [
              /-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
            ])
          : slugId(path, [/[-/](\d{6,})$/i]);

  if (!sourceId) {
    throw new ScrapeError(
      "invalid_listing_url",
      "No se reconoce el identificador del anuncio en ese enlace.",
      {
        hint:
          source === "wallapop"
            ? "Abre el anuncio, usa «Compartir» y copia el enlace que empieza por wallapop.com/item/."
            : "Copia el enlace completo del anuncio, no el de los resultados de búsqueda.",
        status: 400,
      },
    );
  }

  return { source, url: url.toString(), sourceId };
}
