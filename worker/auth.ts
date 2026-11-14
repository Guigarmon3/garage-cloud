import type { SessionUser } from "../shared/types";
import { passwordProblem } from "../shared/password";
import type { Env } from "./env";
import {
  createSessionRow,
  deleteSessionRow,
  findSessionUser,
} from "./users";

const COOKIE_NAME = "__Secure-garage_session";
const LEGACY_COOKIE_NAME = "garage_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const MAX_LOGIN_PASSWORD_LENGTH = 256;

/**
 * PBKDF2-HMAC-SHA256. Workers rechaza más de 100.000 iteraciones por llamada,
 * así que se usa el máximo permitido. El coste se guarda dentro del hash para
 * poder subirlo si Cloudflare amplía el límite sin invalidar cuentas antiguas.
 */
const ITERATIONS = 100_000;
const KEY_BYTES = 32;
const SALT_BYTES = 16;
const DUMMY_SALT = new Uint8Array([
  0x9f, 0x2c, 0x41, 0x7a, 0x18, 0xd3, 0x55, 0x0b, 0x8e, 0x64, 0x22, 0xf1, 0x3c, 0x97, 0x6d, 0x04,
]);

const encoder = new TextEncoder();

function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a[index] ^ b[index];
  return diff === 0;
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

export async function sha256Hex(value: string): Promise<string> {
  return hex(await sha256(value));
}

async function derive(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    key,
    KEY_BYTES * 8,
  );
  return new Uint8Array(bits);
}

export function normaliseEmail(value: string): string {
  return value
    .trim()
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .toLowerCase();
}

export function normaliseName(value: string): string {
  return value
    .trim()
    .normalize("NFKC")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ");
}

export function validateName(value: string): string | null {
  const name = normaliseName(value);
  if (name.length < 2 || name.length > 60) {
    return "Escribe tu nombre (entre 2 y 60 caracteres).";
  }
  return null;
}

export function validateEmail(value: string): string | null {
  if (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
    return "Escribe un correo electrónico válido.";
  }
  return null;
}

export function validatePassword(
  value: string,
  context: { email?: string; name?: string } = {},
): string | null {
  return passwordProblem(value, context);
}

/** Una contraseña de login nunca debe ser enorme; el máximo real es 256. */
export function isReasonableLoginPassword(value: string): boolean {
  return value.length > 0 && value.length <= MAX_LOGIN_PASSWORD_LENGTH;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await derive(password, salt, ITERATIONS);
  return `pbkdf2-sha256$${ITERATIONS}$${base64Url(salt)}$${base64Url(hash)}`;
}

export interface PasswordCheck {
  ok: boolean;
  needsRehash: boolean;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<PasswordCheck> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256") {
    return { ok: false, needsRehash: false };
  }
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > ITERATIONS) {
    return { ok: false, needsRehash: false };
  }
  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = fromBase64Url(parts[2]);
    expected = fromBase64Url(parts[3]);
  } catch {
    return { ok: false, needsRehash: false };
  }
  if (salt.length !== SALT_BYTES || expected.length !== KEY_BYTES) {
    return { ok: false, needsRehash: false };
  }
  let actual: Uint8Array;
  try {
    actual = await derive(password, salt, iterations);
  } catch {
    return { ok: false, needsRehash: false };
  }
  return {
    ok: bytesEqual(actual, expected),
    needsRehash: iterations < ITERATIONS,
  };
}

/** Deriva con el mismo coste cuando el correo no existe, para no delatar cuentas por tiempo. */
export async function burnPassword(password: string): Promise<void> {
  await derive(password, DUMMY_SALT, ITERATIONS);
}

export function readCookie(request: Request, name = COOKIE_NAME): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return null;
}

function sessionCookie(env: Env, value: string, maxAge: number): string {
  return [
    `${COOKIE_NAME}=${value}`,
    `Path=${env.APP_BASE || "/coches"}`,
    `Max-Age=${maxAge}`,
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
  ].join("; ");
}

export async function getSessionUser(
  request: Request,
  env: Env,
): Promise<SessionUser | undefined> {
  const token = readCookie(request);
  if (!token) return undefined;
  return findSessionUser(env, await sha256Hex(token));
}

export async function currentSessionHash(request: Request): Promise<string | null> {
  const token = readCookie(request);
  return token ? sha256Hex(token) : null;
}

export async function createSessionCookie(env: Env, userId: string): Promise<string> {
  const token = base64Url(randomBytes(32));
  const tokenHash = await sha256Hex(token);
  const expiresAt = Date.now() + MAX_AGE_SECONDS * 1000;
  await createSessionRow(env, tokenHash, userId, expiresAt);
  return sessionCookie(env, token, MAX_AGE_SECONDS);
}

export async function destroyCurrentSession(request: Request, env: Env): Promise<void> {
  const tokenHash = await currentSessionHash(request);
  if (!tokenHash) return;
  await deleteSessionRow(env, tokenHash);
}

export function clearSessionCookie(env: Env): string {
  return sessionCookie(env, "", 0);
}

export function clearLegacyCookie(env: Env): string {
  return [
    `${LEGACY_COOKIE_NAME}=`,
    `Path=${env.APP_BASE || "/coches"}`,
    "Max-Age=0",
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
  ].join("; ");
}
