/**
 * Authentication unit tests: password hashing, sessions, one-time links,
 * login throttling, roles, user helpers and Google sign-in claim checks.
 */
import { beforeAll, afterAll, beforeEach, afterEach, describe, expect, it } from "vitest";
import { initTestDb, cleanupTestDb, wipeAll } from "./test-db";

/* eslint-disable @typescript-eslint/no-explicit-any */
let prisma: any;
let auth: any, users: any, sso: any, setup: any;
let dbFile: string;

beforeAll(async () => {
  dbFile = initTestDb("auth");
  ({ prisma } = await import("@/lib/db"));
  auth = await import("@/lib/auth-core");
  users = await import("@/lib/users");
  sso = await import("@/lib/sso");
  setup = await import("@/lib/setup");
});

afterAll(async () => {
  await prisma.$disconnect();
  cleanupTestDb(dbFile);
});

const SSO_ENV = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "APP_URL", "SSO_ALLOWED_DOMAIN"];

beforeEach(async () => {
  await wipeAll(prisma);
  for (const k of SSO_ENV) delete process.env[k];
});

afterEach(() => {
  for (const k of SSO_ENV) delete process.env[k];
});

async function makeUser(overrides: Record<string, unknown> = {}) {
  return prisma.user.create({
    data: {
      name: "Ada Admin",
      email: "ada@test.dev",
      role: "admin",
      passwordHash: await auth.hashPassword("correct horse battery"),
      ...overrides,
    },
  });
}

describe("passwords", () => {
  it("hashes with a random salt and verifies only the right password", async () => {
    const a = await auth.hashPassword("correct horse battery");
    const b = await auth.hashPassword("correct horse battery");
    expect(a).not.toBe(b);
    expect(a.startsWith("scrypt$")).toBe(true);
    expect(await auth.verifyPassword("correct horse battery", a)).toBe(true);
    expect(await auth.verifyPassword("wrong", a)).toBe(false);
    expect(await auth.verifyPassword("anything", null)).toBe(false);
    expect(await auth.verifyPassword("anything", "garbage")).toBe(false);
  });

  it("enforces a minimum length", () => {
    expect(auth.passwordProblem("short")).toMatch(/at least 10/);
    expect(auth.passwordProblem(undefined)).toBeTruthy();
    expect(auth.passwordProblem("long enough password")).toBeNull();
  });
});

describe("authenticate", () => {
  it("accepts the right password, case-insensitively on email", async () => {
    const user = await makeUser();
    expect((await auth.authenticate("ADA@test.dev ", "correct horse battery"))?.id).toBe(user.id);
  });

  it("rejects wrong passwords, unknown users, deactivated users and password-less users", async () => {
    await makeUser();
    await makeUser({ email: "off@test.dev", active: false });
    await makeUser({ email: "sso@test.dev", passwordHash: null });
    expect(await auth.authenticate("ada@test.dev", "nope")).toBeNull();
    expect(await auth.authenticate("ghost@test.dev", "correct horse battery")).toBeNull();
    expect(await auth.authenticate("off@test.dev", "correct horse battery")).toBeNull();
    expect(await auth.authenticate("sso@test.dev", "correct horse battery")).toBeNull();
  });
});

describe("sessions", () => {
  it("resolves a token to its user and stores only a hash", async () => {
    const user = await makeUser();
    const { token } = await auth.createSession(user.id, "vitest");
    const row = await prisma.session.findFirstOrThrow({ omit: { tokenHash: false } });
    expect(row.tokenHash).not.toBe(token);
    expect(row.tokenHash).toHaveLength(64);

    const resolved = await auth.userForSessionToken(token);
    expect(resolved).toMatchObject({ id: user.id, role: "admin", email: "ada@test.dev" });
    expect(await auth.userForSessionToken("not-a-token")).toBeNull();
    expect(await auth.userForSessionToken(undefined)).toBeNull();
  });

  it("expired sessions stop working and are removed", async () => {
    const user = await makeUser();
    const { token } = await auth.createSession(user.id);
    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await auth.userForSessionToken(token)).toBeNull();
    expect(await prisma.session.count()).toBe(0);
  });

  it("deactivating a user ends their sessions", async () => {
    const user = await makeUser();
    const { token } = await auth.createSession(user.id);
    await users.setUserActive(user.id, false);
    expect(await auth.userForSessionToken(token)).toBeNull();
  });

  it("logout destroys only that session", async () => {
    const user = await makeUser();
    const a = await auth.createSession(user.id);
    const b = await auth.createSession(user.id);
    await auth.destroySession(a.token);
    expect(await auth.userForSessionToken(a.token)).toBeNull();
    expect(await auth.userForSessionToken(b.token)).not.toBeNull();
  });
});

describe("invite and reset links", () => {
  it("sets the password once, then the link is dead and old sessions are signed out", async () => {
    const user = await makeUser({ passwordHash: null });
    const old = await auth.createSession(user.id);
    const token = await auth.createPasswordToken(user.id, "invite");

    expect(await auth.findPasswordToken(token)).not.toBeNull();
    expect((await auth.consumePasswordToken(token, "brand new password"))?.id).toBe(user.id);
    expect(await auth.authenticate("ada@test.dev", "brand new password")).not.toBeNull();
    expect(await auth.userForSessionToken(old.token)).toBeNull();
    expect(await auth.consumePasswordToken(token, "another password!")).toBeNull();
  });

  it("a newer link invalidates the earlier one, and expired links fail", async () => {
    const user = await makeUser();
    const first = await auth.createPasswordToken(user.id, "reset");
    const second = await auth.createPasswordToken(user.id, "reset");
    expect(await auth.findPasswordToken(first)).toBeNull();
    await prisma.passwordToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await auth.findPasswordToken(second)).toBeNull();
  });
});

describe("login throttling", () => {
  it("blocks after repeated failures and unblocks after the window", () => {
    const key = `test:${Math.random()}`;
    const t0 = 1_000_000;
    for (let i = 0; i < 7; i++) auth.recordLoginFailure(key, t0);
    expect(auth.loginBlocked(key, t0)).toBe(false);
    auth.recordLoginFailure(key, t0);
    expect(auth.loginBlocked(key, t0 + 1000)).toBe(true);
    expect(auth.loginBlocked(key, t0 + 16 * 60_000)).toBe(false);
  });

  it("a successful login clears the count", () => {
    const key = `test:${Math.random()}`;
    for (let i = 0; i < 8; i++) auth.recordLoginFailure(key);
    auth.clearLoginFailures(key);
    expect(auth.loginBlocked(key)).toBe(false);
  });
});

describe("secrets stay server-side", () => {
  it("query results leave out hashes and tokens unless asked for by name", async () => {
    const user = await makeUser();
    await auth.createSession(user.id);
    await auth.createPasswordToken(user.id, "reset");

    const plain = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(plain.passwordHash).toBeUndefined();
    expect("passwordHash" in plain).toBe(false);
    // relations too: this is the shape pages pass to browser components
    const viaRelation = await prisma.session.findFirstOrThrow({ include: { user: true } });
    expect(viaRelation.tokenHash).toBeUndefined();
    expect(viaRelation.user.passwordHash).toBeUndefined();
    expect((await prisma.passwordToken.findFirstOrThrow()).tokenHash).toBeUndefined();

    const asked = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, omit: { passwordHash: false } });
    expect(asked.passwordHash).toMatch(/^scrypt\$/);
  });

  it("a successful login does not return the hash either", async () => {
    await makeUser();
    const user = await auth.authenticate("ada@test.dev", "correct horse battery");
    expect(user).not.toBeNull();
    expect("passwordHash" in user).toBe(false);
  });
});

describe("roles", () => {
  it("orders observer < responder < admin", () => {
    expect(auth.roleAtLeast("admin", "responder")).toBe(true);
    expect(auth.roleAtLeast("responder", "responder")).toBe(true);
    expect(auth.roleAtLeast("observer", "responder")).toBe(false);
    expect(auth.roleAtLeast("responder", "admin")).toBe(false);
    expect(auth.roleAtLeast("nonsense", "observer")).toBe(false);
  });
});

describe("user helpers", () => {
  it("normalises phone numbers to E.164 and rejects junk", () => {
    expect(users.normalizePhone("+1 (303) 555-0100")).toBe("+13035550100");
    expect(users.normalizePhone("")).toBeNull();
    expect(users.normalizePhone(null)).toBeNull();
    expect(() => users.normalizePhone("303-555-0100")).toThrow(/international/);
    expect(() => users.normalizePhone("+12")).toThrow();
  });

  it("creates users with a lower-cased email and a safe default role", async () => {
    const u = await users.createUser({ name: " New Person ", email: "New.Person@Test.dev", role: "superuser" });
    expect(u.email).toBe("new.person@test.dev");
    expect(u.name).toBe("New Person");
    expect(u.role).toBe("responder");
    await expect(users.createUser({ name: "Bad", email: "not-an-email" })).rejects.toThrow(/email/);
  });

  it("counts the other active admins", async () => {
    const a = await makeUser();
    expect(await users.otherActiveAdmins(a.id)).toBe(0);
    await makeUser({ email: "b@test.dev" });
    await makeUser({ email: "c@test.dev", active: false });
    expect(await users.otherActiveAdmins(a.id)).toBe(1);
  });

  it("without SMTP an invite link is returned but not emailed", async () => {
    const u = await makeUser({ passwordHash: null });
    const { link, emailed } = await users.issuePasswordLink(u.id, "invite");
    expect(emailed).toBe(false);
    expect(link).toMatch(/^\/set-password\/.+/);
  });
});

describe("first-run setup", () => {
  it("is needed until somebody can sign in", async () => {
    expect(await setup.needsSetup()).toBe(true);
    await makeUser({ passwordHash: null });
    expect(await setup.needsSetup()).toBe(true);
    await makeUser({ email: "b@test.dev" });
    expect(await setup.needsSetup()).toBe(false);
  });

  it("is never offered when Google sign-in is configured", async () => {
    process.env.GOOGLE_CLIENT_ID = "id";
    process.env.GOOGLE_CLIENT_SECRET = "secret";
    process.env.APP_URL = "https://incidents.example.com";
    expect(await setup.needsSetup()).toBe(false);
  });
});

describe("Google sign-in claims", () => {
  const good = () => ({
    iss: "https://accounts.google.com",
    aud: "client-123",
    exp: Math.floor(Date.now() / 1000) + 600,
    email: "pat@aiwyn.ai",
    email_verified: true,
    hd: "aiwyn.ai",
  });

  beforeEach(() => {
    process.env.GOOGLE_CLIENT_ID = "client-123";
    process.env.SSO_ALLOWED_DOMAIN = "aiwyn.ai";
  });

  it("accepts a valid token for the allowed domain", () => {
    expect(sso.googleClaimsProblem(good())).toBeNull();
  });

  it("rejects the wrong audience, issuer, expiry and unverified email", () => {
    expect(sso.googleClaimsProblem({ ...good(), aud: "someone-else" })).toMatch(/different application/);
    expect(sso.googleClaimsProblem({ ...good(), iss: "https://evil.example" })).toMatch(/issuer/);
    expect(sso.googleClaimsProblem({ ...good(), exp: 1 })).toMatch(/expired/);
    expect(sso.googleClaimsProblem({ ...good(), email_verified: false })).toMatch(/verified/);
  });

  it("rejects accounts outside the allowed domain, including look-alike emails", () => {
    expect(sso.googleClaimsProblem({ ...good(), email: "pat@gmail.com", hd: undefined })).toMatch(/aiwyn\.ai/);
    // personal account whose address merely ends with the domain text
    expect(sso.googleClaimsProblem({ ...good(), email: "pat@notaiwyn.ai", hd: "notaiwyn.ai" })).toMatch(/aiwyn\.ai/);
    // right-looking email but not actually a member of the Workspace
    expect(sso.googleClaimsProblem({ ...good(), hd: undefined })).toMatch(/aiwyn\.ai/);
  });
});
