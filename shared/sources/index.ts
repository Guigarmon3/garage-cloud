import type { ParsedCar } from "./types.js";
import { ScrapeError } from "./types.js";
import { parseAutoScout24 } from "./autoscout24.js";
import { parseCochesNet } from "./cochesnet.js";
import { parseMilanuncios } from "./milanuncios.js";
import { parseWallapop } from "./wallapop.js";
import type { ListingRef } from "../detect.js";
import { uniqueStrings } from "../util.js";

export function parseListing(html: string, ref: ListingRef): ParsedCar {
  const parsed =
    ref.source === "cochesnet"
      ? parseCochesNet(html, ref.url, ref.sourceId)
      : ref.source === "wallapop"
        ? parseWallapop(html, ref.url, ref.sourceId)
        : ref.source === "autoscout24"
          ? parseAutoScout24(html, ref.url, ref.sourceId)
          : parseMilanuncios(html, ref.url, ref.sourceId);

  const images = uniqueStrings(parsed.images).filter((image) => /^https?:\/\//i.test(image));

  if (!parsed.title || parsed.title.length < 3) {
    throw new ScrapeError("layout_changed", "No se ha podido leer el título del anuncio.", {
      hint: "Guarda la página con Ctrl+S y súbela desde «Tengo problemas».",
    });
  }

  return { ...parsed, images };
}
