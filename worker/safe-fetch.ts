import type { Source } from "../shared/types";

const IMAGE_HOSTS = ["ccdn.es", "wallapop.com", "milanuncios.com", "coches.net", "autoscout24.net"];

const LISTING_HOSTS: Record<Source, string[]> = {
  wallapop: ["wallapop.com"],
  cochesnet: ["coches.net"],
  milanuncios: ["milanuncios.com"],
  autoscout24: ["autoscout24.es"],
};

function hostMatches(hostname: string, suffix: string): boolean {
  return hostname === suffix || hostname.endsWith(`.${suffix}`);
}

function allowedHost(hostname: string, suffixes: string[]): boolean {
  return suffixes.some((suffix) => hostMatches(hostname, suffix));
}

/**
 * Valida una URL remota antes de pedirla. `endsWith("wallapop.com")` a secas
 * aceptaría `evilwallapop.com`; aquí exigimos el punto del subdominio.
 */
export function isAllowedImageUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (url.port === "" || url.port === "443") &&
      allowedHost(url.hostname.toLowerCase(), IMAGE_HOSTS)
    );
  } catch {
    return false;
  }
}

export function isAllowedListingUrl(raw: string, source: Source): boolean {
  try {
    const url = new URL(raw);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (url.port === "" || url.port === "443") &&
      allowedHost(url.hostname.toLowerCase(), LISTING_HOSTS[source])
    );
  } catch {
    return false;
  }
}

/**
 * Sigue redirecciones a mano y valida cada salto. Si una web permitida
 * redirige a 127.0.0.1 o a un dominio interno, se corta antes de pedirlo.
 */
export async function fetchWithAllowlist(
  url: string,
  init: RequestInit,
  isAllowed: (candidate: string) => boolean,
  maxRedirects = 4,
): Promise<Response> {
  let current = url;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (!isAllowed(current)) {
      throw new Error("La URL de destino no está permitida.");
    }

    const response = await fetch(current, { ...init, redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(response.status)) {
      return response;
    }

    const location = response.headers.get("location");
    await response.body?.cancel().catch(() => undefined);
    if (!location) throw new Error("Redirección sin destino.");

    try {
      current = new URL(location, current).toString();
    } catch {
      throw new Error("Redirección no válida.");
    }
  }

  throw new Error("Demasiadas redirecciones.");
}
