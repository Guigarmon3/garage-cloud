import type { Source } from "../types.js";

export interface ParsedCar {
  source: Source;
  sourceId: string;
  url: string;
  title: string;
  brand?: string;
  model?: string;
  version?: string;
  year?: number;
  price?: number;
  km?: number;
  fuel?: string;
  transmission?: string;
  power?: number;
  displacement?: number;
  doors?: number;
  seats?: number;
  bodyType?: string;
  color?: string;
  location?: string;
  seller?: string;
  sellerType?: "private" | "dealer" | "unknown";
  description?: string;
  publishedAt?: string;
  images: string[];
  attributes: Record<string, string | number>;
  isActive?: boolean;
}

export class ScrapeError extends Error {
  code: string;
  hint?: string;
  status: number;

  constructor(code: string, message: string, options: { hint?: string; status?: number } = {}) {
    super(message);
    this.name = "ScrapeError";
    this.code = code;
    this.hint = options.hint;
    this.status = options.status ?? 422;
  }
}

export function isScrapeError(error: unknown): error is ScrapeError {
  return error instanceof ScrapeError;
}
