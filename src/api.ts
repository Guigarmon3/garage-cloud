import type {
  Car,
  CarListItem,
  CarStatus,
  ChallengeInfo,
  ChallengeResponse,
  ImportResponse,
  SessionResponse,
  SessionUser,
  Source,
  Stats,
} from "@shared/types";

export const BASE = "/coches";

export class ApiError extends Error {
  code: string;
  hint?: string;
  status: number;
  challenge?: ChallengeInfo;

  constructor(
    message: string,
    options: { code?: string; hint?: string; status?: number; challenge?: ChallengeInfo } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.code = options.code ?? "error";
    this.hint = options.hint;
    this.status = options.status ?? 500;
    this.challenge = options.challenge;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    type ErrorBody = {
      error?: { code?: string; message?: string; hint?: string };
      challenge?: ChallengeInfo;
    };
    let body: ErrorBody | null = null;
    try {
      body = (await response.json()) as ErrorBody;
    } catch {
      // Respuesta sin JSON.
    }
    throw new ApiError(body?.error?.message ?? "No se ha podido completar la operación.", {
      code: body?.error?.code,
      hint: body?.error?.hint,
      status: response.status,
      challenge: body?.challenge,
    });
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function getSession() {
  return request<SessionResponse>("/api/session");
}

export function login(email: string, password: string) {
  return request<SessionResponse>("/api/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

export function register(input: RegisterInput) {
  return request<SessionResponse>("/api/register", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function logout() {
  return request<{ authenticated: boolean }>("/api/logout", { method: "POST" });
}

export function changePassword(currentPassword: string, newPassword: string) {
  return request<SessionResponse>("/api/account/password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export function logoutAll() {
  return request<{ authenticated: boolean }>("/api/account/logout-all", { method: "POST" });
}

export interface CarsResponse {
  items: CarListItem[];
  total: number;
}

export function getCars(params: { q?: string; status?: string; source?: string; sort?: string } = {}) {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.status && params.status !== "all") query.set("status", params.status);
  if (params.source && params.source !== "all") query.set("source", params.source);
  if (params.sort) query.set("sort", params.sort);
  query.set("limit", "1000");
  return request<CarsResponse>(`/api/cars?${query.toString()}`);
}

export function getCar(id: string) {
  return request<Car>(`/api/cars/${encodeURIComponent(id)}`);
}

export function getStats() {
  return request<Stats>("/api/stats");
}

export function saveCar(car: unknown) {
  return request<ImportResponse>("/api/cars", {
    method: "POST",
    body: JSON.stringify({ car }),
  });
}

export function refreshParsed(id: string, car: unknown) {
  return request<Car>(`/api/cars/${encodeURIComponent(id)}/refresh`, {
    method: "POST",
    body: JSON.stringify({ car }),
  });
}

export function archiveMedia(id: string, index: number) {
  return request<Car>(`/api/cars/${encodeURIComponent(id)}/media`, {
    method: "POST",
    body: JSON.stringify({ index }),
  });
}

export function resetFailedImages(id: string) {
  return request<Car>(`/api/cars/${encodeURIComponent(id)}/retry-images`, {
    method: "POST",
  });
}

type EditableCarFields = Pick<
  Car,
  | "status"
  | "notes"
  | "price"
  | "title"
  | "brand"
  | "model"
  | "version"
  | "year"
  | "km"
  | "fuel"
  | "transmission"
  | "power"
  | "displacement"
  | "doors"
  | "seats"
  | "bodyType"
  | "color"
  | "location"
  | "seller"
  | "sellerType"
  | "description"
  | "negoAsk"
  | "negoOffer"
  | "negoMax"
  | "negoPitch"
  | "negoWhy"
  | "negoStep"
  | "valValue"
  | "valFloor"
  | "valCheck"
  | "valNote"
  | "topPick"
  | "topPickWhy"
  | "isActive"
  | "lastCheckedAt"
>;

/** null borra el dato; los campos que no se envían se quedan como estaban. */
export type CarPatch = {
  [K in keyof EditableCarFields]?: EditableCarFields[K] | null;
};

export function patchCar(id: string, patch: CarPatch) {
  return request<Car>(`/api/cars/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function removeCar(id: string) {
  return request<void>(`/api/cars/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function startChallenge(url: string, kind: "import" | "refresh", carId?: string) {
  return request<ChallengeResponse>("/api/challenge", {
    method: "POST",
    body: JSON.stringify({ url, kind, carId }),
  });
}

export function getChallenge(id: string) {
  return request<ChallengeResponse>(`/api/challenge/${encodeURIComponent(id)}`);
}

export function checkChallenge(id: string) {
  return request<ChallengeResponse>(`/api/challenge/${encodeURIComponent(id)}/check`, {
    method: "POST",
  });
}

export function focusChallenge(id: string) {
  return request<{ ok: boolean }>(`/api/challenge/${encodeURIComponent(id)}/focus`, {
    method: "POST",
  });
}

export function cancelChallenge(id: string) {
  return request<ChallengeResponse>(`/api/challenge/${encodeURIComponent(id)}/cancel`, {
    method: "POST",
  });
}

export async function getChallengeHtml(id: string): Promise<string> {
  const response = await fetch(`${BASE}/api/challenge/${encodeURIComponent(id)}/html`);
  if (!response.ok) {
    throw new ApiError("No se ha podido recuperar el anuncio verificado.", {
      status: response.status,
    });
  }
  return response.text();
}

export function exportUrl(format: "json" | "csv") {
  return `${BASE}/api/export?format=${format}`;
}

export function setStatus(id: string, status: CarStatus) {
  return patchCar(id, { status });
}

export function toggleShortlist(id: string, current: CarStatus) {
  return patchCar(id, { status: current === "shortlist" ? "candidate" : "shortlist" });
}

export type { Car, CarListItem, CarStatus, SessionUser, Source, Stats };
