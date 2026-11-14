const NUMBER_WORDS: Record<string, string> = {
  automatico: "Automático",
  automático: "Automático",
  automatic: "Automático",
  manual: "Manual",
  manuales: "Manual",
  diesel: "Diésel",
  diésel: "Diésel",
  gasolina: "Gasolina",
  gasoline: "Gasolina",
  hybrid: "Híbrido",
  híbrido: "Híbrido",
  hibrido: "Híbrido",
  electric: "Eléctrico",
  eléctrico: "Eléctrico",
  electrico: "Eléctrico",
  glp: "GLP",
  gas: "Gas",
};

export function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value
    .replace(/\u00a0/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.length ? text : undefined;
}

export function normaliseBrand(value: unknown): string | undefined {
  const text = cleanText(value);
  if (!text) return undefined;
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= 3) return compact.toUpperCase();
  return compact
    .toLowerCase()
    .split(" ")
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ")
    .replace(/\bMercedes-benz\b/i, "Mercedes-Benz")
    .replace(/\bAlfa-romeo\b/i, "Alfa Romeo")
    .replace(/\bLand-rover\b/i, "Land Rover");
}

export function normaliseModel(value: unknown): string | undefined {
  const text = cleanText(value);
  if (!text) return undefined;
  if (text !== text.toUpperCase() || text === text.toLowerCase()) return text;
  return text
    .toLowerCase()
    .split(" ")
    .map((word) => (word.length <= 3 ? word.toUpperCase() : word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ")
    .replace(/\b(\d+)([a-z])\b/g, (_match, digits: string, letter: string) => `${digits}${letter.toUpperCase()}`);
}

export function normaliseLabel(value: unknown): string | undefined {
  const text = cleanText(value);
  if (!text) return undefined;
  const key = text.toLowerCase().trim();
  return NUMBER_WORDS[key] ?? text;
}

export function parsePrice(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  if (typeof value !== "string") return undefined;

  const text = value.replace(/[^\d.,]/g, "").trim();
  if (!text) return undefined;

  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(text)) {
    return Math.round(Number(text.replace(/\./g, "").replace(",", ".")));
  }
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(text)) {
    return Math.round(Number(text.replace(/,/g, "")));
  }
  if (/^\d+,\d{1,2}$/.test(text)) {
    return Math.round(Number(text.replace(",", ".")));
  }
  const number = Number(text.replace(/,/g, ""));
  return Number.isFinite(number) ? Math.round(number) : undefined;
}

export function parseInteger(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  if (typeof value !== "string") return undefined;
  const match = value.replace(/[^\d.,]/g, "").match(/\d[\d.,]*/);
  if (!match) return undefined;
  const price = parsePrice(match[0]);
  return price;
}

export function parseFirstNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return undefined;
  const match = value.match(/\d+(?:[.,]\d+)?/);
  if (!match) return undefined;
  return Number(match[0].replace(",", "."));
}

export function slugId(url: string, patterns: RegExp[]): string | undefined {
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match?.[1]) return match[1];
  }
  return undefined;
}

export function uniqueStrings(values: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (!value) continue;
    const key = value.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

export function absoluteUrl(value: string, base: string): string {
  try {
    return new URL(value, base).toString();
  } catch {
    return value;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
