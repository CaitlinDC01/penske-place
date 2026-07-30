import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { ensureSchema, sql } from "./db";

const scrypt = promisify(scryptCallback);
export const SESSION_COOKIE = "penske_place_session";
const SESSION_DAYS = 30;

export type CompanionUser = {
  id: string;
  email: string;
  displayName: string;
};

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export async function hashPassword(password: string, salt?: string) {
  const passwordSalt = salt || randomBytes(16).toString("hex");
  const derived = (await scrypt(password, passwordSalt, 64)) as Buffer;
  return {
    salt: passwordSalt,
    hash: derived.toString("hex"),
  };
}

export async function verifyPassword(
  password: string,
  salt: string,
  expectedHash: string,
) {
  const { hash } = await hashPassword(password, salt);
  const actual = Buffer.from(hash, "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createUser(input: {
  email: string;
  displayName: string;
  password: string;
}) {
  await ensureSchema();
  const query = sql();
  const id = randomUUID();
  const credentials = await hashPassword(input.password);
  const rows = (await query`
    INSERT INTO penske_users (
      id, email, display_name, password_hash, password_salt
    )
    SELECT
      ${id},
      ${normalizeEmail(input.email)},
      ${input.displayName.trim()},
      ${credentials.hash},
      ${credentials.salt}
    WHERE NOT EXISTS (SELECT 1 FROM penske_users)
    ON CONFLICT (email) DO NOTHING
    RETURNING id, email, display_name
  `) as { id: string; email: string; display_name: string }[];
  return rows[0] || null;
}

export async function findUserByEmail(email: string) {
  await ensureSchema();
  const query = sql();
  const rows = (await query`
    SELECT id, email, display_name, password_hash, password_salt
    FROM penske_users
    WHERE email = ${normalizeEmail(email)}
    LIMIT 1
  `) as {
    id: string;
    email: string;
    display_name: string;
    password_hash: string;
    password_salt: string;
  }[];
  return rows[0] || null;
}

export async function createSession(userId: string) {
  await ensureSchema();
  const query = sql();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(
    Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000,
  );
  await query`
    DELETE FROM penske_sessions
    WHERE expires_at < NOW()
  `;
  await query`
    INSERT INTO penske_sessions (token_hash, user_id, expires_at)
    VALUES (${tokenHash(token)}, ${userId}, ${expiresAt.toISOString()})
  `;
  return { token, expiresAt };
}

export async function deleteSession(token: string) {
  await ensureSchema();
  const query = sql();
  await query`
    DELETE FROM penske_sessions
    WHERE token_hash = ${tokenHash(token)}
  `;
}

export async function currentUser(): Promise<CompanionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  await ensureSchema();
  const query = sql();
  const rows = (await query`
    SELECT u.id, u.email, u.display_name
    FROM penske_sessions s
    JOIN penske_users u ON u.id = s.user_id
    WHERE s.token_hash = ${tokenHash(token)}
      AND s.expires_at > NOW()
    LIMIT 1
  `) as { id: string; email: string; display_name: string }[];
  const user = rows[0];
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
  };
}

export function validSetupCode(value: string) {
  const expected = process.env.SETUP_CODE || "";
  if (!expected || !value) return false;
  const actualBuffer = Buffer.from(value);
  const expectedBuffer = Buffer.from(expected);
  return (
    actualBuffer.length === expectedBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const forwardedHost =
    request.headers.get("x-forwarded-host") || request.headers.get("host");
  try {
    return new URL(origin).host === forwardedHost;
  } catch {
    return false;
  }
}
