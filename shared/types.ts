export type Source = "wallapop" | "cochesnet" | "milanuncios" | "autoscout24";

export type CarStatus = "candidate" | "shortlist" | "discarded" | "bought";

export type ImageStatus = "pending" | "ready" | "failed";

export interface CarImage {
  id: string;
  remote: string;
  local?: {
    w400: string;
    w800: string;
    w1800: string;
  };
  width?: number;
  height?: number;
  avg?: string;
  status: ImageStatus;
}

export interface PricePoint {
  price: number;
  at: string;
}

export interface Car {
  id: string;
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
  status: CarStatus;
  notes?: string;
  /** Precio que pide el vendedor. */
  negoAsk?: number;
  /** Lo que ofertarías tú. */
  negoOffer?: number;
  /** Tu precio máximo: hasta dónde llegarías. */
  negoMax?: number;
  /** La frase que le dirías al vendedor. */
  negoPitch?: string;
  /** Por qué ofreces eso. */
  negoWhy?: string;
  /** Segunda oferta si rechaza la de apertura. */
  negoStep?: number;
  /** Lo que vale el coche en el mercado, en tu opinión. */
  valValue?: number;
  /** Suelo: lo mínimo por lo que esperas cerrarlo. */
  valFloor?: number;
  /** Lo que cuesta la comprobación antes de comprar. */
  valCheck?: number;
  /** Por qué esos números. */
  valNote?: string;
  /** Marcado como la mejor opción del garaje. */
  topPick?: boolean;
  /** Por qué es el #1, en tus palabras. */
  topPickWhy?: string;
  images: CarImage[];
  attributes: Record<string, string | number>;
  priceHistory: PricePoint[];
  isActive: boolean;
  archiving: boolean;
  createdAt: string;
  updatedAt: string;
  lastSyncedAt?: string;
  /** Última comprobación de si el anuncio seguía a la venta. */
  lastCheckedAt?: string;
  lastError?: string;
}

export type CarListItem = Omit<Car, "description" | "attributes" | "notes">;

export interface Stats {
  total: number;
  shortlist: number;
  archivedPhotos: number;
  averagePrice: number | null;
  bySource: Record<Source, number>;
  lastImportAt: string | null;
}

export interface ImportResponse {
  car: Car;
  duplicate: boolean;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

export interface SessionResponse {
  authenticated: boolean;
  user?: SessionUser;
}

export type ChallengeStatus = "pending" | "solved" | "failed" | "cancelled";

export interface ChallengeInfo {
  id: string;
  kind: "import" | "refresh";
  status: ChallengeStatus;
  source: Source;
  url: string;
  message: string;
  hint?: string;
  error?: string;
  /** La plataforma bloquea la ventana remota por IP/geolocalización, no por captcha. */
  hardBlock?: boolean;
  /** Motivo técnico del bloqueo duro (visible solo en segundo plano). */
  blockReason?: string;
  car?: Car;
  carId?: string;
  duplicate?: boolean;
  liveViewUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChallengeResponse {
  challenge: ChallengeInfo;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    hint?: string;
  };
  challenge?: ChallengeInfo;
}

export interface CarsQuery {
  q?: string;
  status?: CarStatus | "all";
  source?: Source | "all";
  sort?: "recent" | "price-asc" | "price-desc" | "km-asc" | "year-desc";
}

export const SOURCE_LABELS: Record<Source, string> = {
  wallapop: "Wallapop",
  cochesnet: "coches.net",
  milanuncios: "Milanuncios",
  autoscout24: "AutoScout24",
};

export const STATUS_LABELS: Record<CarStatus, string> = {
  candidate: "Candidato",
  shortlist: "Favorito",
  discarded: "Descartado",
  bought: "Comprado",
};
