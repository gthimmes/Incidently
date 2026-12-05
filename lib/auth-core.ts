// Authentication primitives: password hashing, server-side sessions, and
// one-time invite/reset tokens. Framework-free so the engines can be unit
// tested; the Next.js cookie plumbing lives in lib/auth.ts.

import crypto from "crypto";
import { prisma } from "./db";

export const ROLES = ["observer", "responder", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, { label: string; description: string }> = {
  admin: { label: "Admin", description: "Everything, including users, on-call configuration and integrations" },
  responder: { label: "Responder", description: "Declare and run incidents, acknowledge pages, edit runbooks and postmortems" },
  observer: { label: "Observer", description: "Read-only access" },
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function roleAtLeast(role: string, min: Role): boolean {
  return ROLES.indexOf(role as Role) >= ROLES.indexOf(min);
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatarColor: string;
  timezone: string;
  phone: string | null;
}

const SESSION_DAYS = 14;
const SESSION_TOUCH_MS = 5 * 60_000;
export const SESSION_MAX_AGE_SECONDS = SESSION_DAYS * 24 * 3600;
export const MIN_PASSWORD_LENGTH = 10;

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

// ─── Passwords ──────────────────────────────────────────────────────────────

const SCRYPT_KEYLEN = 64;

function scrypt(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, { N: 16384, r: 8, p: 1 }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

/** Returns "scrypt$<salt b64>$<hash b64>". */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [scheme, saltB64, hashB64] = stored.split("$");
  if (scheme !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(password, Buffer.from(saltB64, "base64"));
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/** Returns an error message, or null when the password is acceptable. */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  if (password.length > 200) return "Password is too long";
  return null;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// ─── Login throttling (per process; the app runs as a single instance) ──────

const MAX_FAILURES = 8;
const FAILURE_WINDOW_MS = 15 * 60_000;
const failures = new Map<string, { count: number; first: number }>();

export function loginBlocked(key: string, now = Date.now()): boolean {
  const f = failures.get(key);
  if (!f) return false;
  if (now - f.first > FAILURE_WINDOW_MS) {
    failures.delete(key);
    return false;
  }
  return f.count >= MAX_FAILURES;
}

export function recordLoginFailure(key: string, now = Date.now()): void {
  const f = failures.get(key);
  if (!f || now - f.first > FAILURE_WINDOW_MS) failures.set(key, { count: 1, first: now });
  else f.count += 1;
  if (failures.size > 5000) {
    for (const [k, v] of failures) if (now - v.first > FAILURE_WINDOW_MS) failures.delete(k);
  }
}

export function clearLoginFailures(key: string): void {
  failures.delete(key);
}

/** Checks credentials. Returns the user, or null (same result for unknown user and wrong password). */
export async function authenticate(email: string, password: string) {
  const user = await prisma.user.findUnique({
    where: { email: normalizeEmail(email) },
    omit: { passwordHash: false },
  });
  if (!user || !user.active || !user.passwordHash) {
    // spend comparable time so response timing does not reveal which emails exist
    await scrypt(password, Buffer.alloc(16));
    return null;
  }
  if (!(await verifyPassword(password, user.passwordHash))) return null;
  // never hand the hash back to callers
  const { passwordHash: _hash, ...safe } = user;
  void _hash;
  return safe;
}

// ─── Sessions ───────────────────────────────────────────────────────────────

export async function createSession(userId: string, userAgent?: string | null) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);
  await prisma.session.create({
    data: { tokenHash: sha256(token), userId, expiresAt, userAgent: userAgent?.slice(0, 300) ?? null },
  });
  await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  return { token, expiresAt };
}

/** Resolves a session cookie value to its user, or null if missing, expired or deactivated. */
export async function userForSessionToken(token: string | null | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: true },
  });
  if (!session) return null;
  const now = Date.now();
  if (session.expiresAt.getTime() <= now || !session.user.active) {
    await prisma.session.deleteMany({ where: { id: session.id } });
    return null;
  }
  if (now - session.lastSeenAt.getTime() > SESSION_TOUCH_MS) {
    // sliding expiry: an active user stays signed in
    await prisma.session
      .update({
        where: { id: session.id },
        data: { lastSeenAt: new Date(now), expiresAt: new Date(now + SESSION_MAX_AGE_SECONDS * 1000) },
      })
      .catch(() => undefined);
  }
  const u = session.user;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: isRole(u.role) ? u.role : "observer",
    avatarColor: u.avatarColor,
    timezone: u.timezone,
    phone: u.phone,
  };
}

export async function destroySession(token: string | null | undefined): Promise<void> {
  if (!token) return;
  await prisma.session.deleteMany({ where: { tokenHash: sha256(token) } });
}

export async function destroyUserSessions(userId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { userId } });
}

export async function pruneExpiredSessions(): Promise<number> {
  const { count } = await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.passwordToken.deleteMany({
    where: { expiresAt: { lt: new Date(Date.now() - 7 * 24 * 3600_000) } },
  });
  return count;
}

// ─── Invite / reset tokens ──────────────────────────────────────────────────

const TOKEN_TTL_MS = { invite: 7 * 24 * 3600_000, reset: 2 * 3600_000 } as const;

export async function createPasswordToken(userId: string, purpose: "invite" | "reset"): Promise<string> {
  const token = crypto.randomBytes(32).toString("base64url");
  // a new link supersedes any earlier unused ones
  await prisma.passwordToken.deleteMany({ where: { userId, usedAt: null } });
  await prisma.passwordToken.create({
    data: { tokenHash: sha256(token), userId, purpose, expiresAt: new Date(Date.now() + TOKEN_TTL_MS[purpose]) },
  });
  return token;
}

export async function findPasswordToken(token: string) {
  const row = await prisma.passwordToken.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: true },
  });
  if (!row || row.usedAt || row.expiresAt.getTime() <= Date.now() || !row.user.active) return null;
  return row;
}

/** Sets the password from a one-time link and signs out every existing session. */
export async function consumePasswordToken(token: string, password: string) {
  const row = await findPasswordToken(token);
  if (!row) return null;
  await prisma.passwordToken.update({ where: { id: row.id }, data: { usedAt: new Date() } });
  await prisma.user.update({ where: { id: row.userId }, data: { passwordHash: await hashPassword(password) } });
  await destroyUserSessions(row.userId);
  return row.user;
}
