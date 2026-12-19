import crypto from "node:crypto";
import { promisify } from "node:util";
import type { Db } from "../db.ts";
import { env } from "../env.ts";

const scrypt = promisify(crypto.scrypt) as (password: string, salt: string, keylen: number) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = await scrypt(password, salt, 64);
  return `scrypt$16384$${salt}$${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "scrypt") return false;
  const [, , salt, hashHex] = parts;
  const derived = await scrypt(password, salt!, 64);
  const expected = Buffer.from(hashHex!, "hex");
  if (expected.length !== derived.length) return false;
  return crypto.timingSafeEqual(expected, derived);
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export interface SessionUser {
  id: string;
  institutionId: string;
  email: string;
  displayName: string;
  role: "admin" | "instructor" | "student";
  institutionName: string;
  institutionSlug: string;
}

export async function createSession(db: Db, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + env.sessionTtlHours * 3600 * 1000);
  await db.query(
    "insert into sessions (id, user_id, token_hash, expires_at) values ($1, $2, $3, $4)",
    [crypto.randomUUID(), userId, hashToken(token), expiresAt],
  );
  return { token, expiresAt };
}

export async function getUserBySessionToken(db: Db, token: string): Promise<SessionUser | null> {
  if (!token) return null;
  const row = await db.one<{
    id: string;
    institution_id: string;
    email: string;
    display_name: string;
    role: "admin" | "instructor" | "student";
    institution_name: string;
    institution_slug: string;
  }>(
    `select u.id, u.institution_id, u.email, u.display_name, u.role,
            i.name as institution_name, i.slug as institution_slug
       from sessions s
       join users u on u.id = s.user_id
       join institutions i on i.id = u.institution_id
      where s.token_hash = $1 and s.expires_at > now() and u.status = 'active'`,
    [hashToken(token)],
  );
  if (!row) return null;
  return {
    id: row.id,
    institutionId: row.institution_id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    institutionName: row.institution_name,
    institutionSlug: row.institution_slug,
  };
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.query("delete from sessions where token_hash = $1", [hashToken(token)]);
}

export interface ApiKeyContext {
  keyId: string;
  institutionId: string;
  scopes: string[];
}

export function generateApiKey(): { plain: string; prefix: string; hash: string } {
  const secret = crypto.randomBytes(24).toString("base64url");
  const plain = `ltn_${secret}`;
  return { plain, prefix: plain.slice(0, 10), hash: hashToken(plain) };
}

export async function resolveApiKey(db: Db, plain: string): Promise<ApiKeyContext | null> {
  const row = await db.one<{ id: string; institution_id: string; scopes: string[] }>(
    `select id, institution_id, scopes from api_keys
      where key_hash = $1 and revoked_at is null`,
    [hashToken(plain)],
  );
  if (!row) return null;
  await db.query("update api_keys set last_used_at = now() where id = $1", [row.id]);
  return { keyId: row.id, institutionId: row.institution_id, scopes: row.scopes ?? [] };
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "institution";
}
