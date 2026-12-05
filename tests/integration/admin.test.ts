/**
 * Integration tests for sign-in, roles, and the admin configuration API,
 * over real HTTP against the running app (same requirements as api.test.ts).
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { execSync } from "child_process";
import path from "path";

const BASE = process.env.APP_URL || "http://localhost:3000";
const ROOT = path.resolve(__dirname, "../..");
const PASSWORD = process.env.SEED_PASSWORD || "incidently-demo";

/* eslint-disable @typescript-eslint/no-explicit-any */
let prisma: any;

interface Client {
  cookie: string;
  get(p: string): Promise<{ status: number; body: any }>;
  post(p: string, data?: unknown): Promise<{ status: number; body: any }>;
  patch(p: string, data: unknown): Promise<{ status: number; body: any }>;
  put(p: string, data: unknown): Promise<{ status: number; body: any }>;
  del(p: string): Promise<{ status: number; body: any }>;
}

function client(cookie = ""): Client {
  const call = async (method: string, p: string, data?: unknown) => {
    const res = await fetch(`${BASE}${p}`, {
      method,
      redirect: "manual",
      headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    let body: any = null;
    try {
      body = await res.json();
    } catch {
      /* non-JSON */
    }
    return { status: res.status, body };
  };
  return {
    cookie,
    get: (p) => call("GET", p),
    post: (p, d) => call("POST", p, d ?? {}),
    patch: (p, d) => call("PATCH", p, d),
    put: (p, d) => call("PUT", p, d),
    del: (p) => call("DELETE", p),
  };
}

async function signIn(email: string, password = PASSWORD): Promise<Client> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`sign-in as ${email} failed: ${res.status}`);
  return client((res.headers.get("set-cookie") ?? "").split(";")[0]);
}

const reseed = () => execSync("npx tsx prisma/seed.ts", { cwd: ROOT, stdio: "pipe" });

let admin: Client, responder: Client, observer: Client;
const anon = client();

beforeAll(async () => {
  delete process.env.DATABASE_URL;
  reseed();
  ({ prisma } = await import("@/lib/db"));
  admin = await signIn("glenn.thimmes@aiwyn.ai");
  responder = await signIn("maya@aiwyn.ai");
  observer = await signIn("olivia@aiwyn.ai");
}, 60_000);

afterAll(async () => {
  reseed();
  await prisma?.$disconnect();
}, 60_000);

describe("signed-out access", () => {
  it("refuses every internal API route", async () => {
    const attempts: Array<[string, string]> = [
      ["POST", "/api/incidents"],
      ["GET", "/api/incidents"],
      ["GET", "/api/search?q=payments"],
      ["GET", "/api/export/incidents"],
      ["GET", "/api/apikeys"],
      ["POST", "/api/apikeys"],
      ["GET", "/api/webhooks"],
      ["GET", "/api/settings/jira"],
      ["POST", "/api/users"],
      ["POST", "/api/services"],
      ["POST", "/api/schedules"],
      ["POST", "/api/policies"],
      ["POST", "/api/runbooks"],
      ["POST", "/api/maintenance"],
      ["POST", "/api/alerts/test"],
      ["PATCH", "/api/profile"],
      ["POST", "/api/settings/ingest-token"],
    ];
    for (const [method, p] of attempts) {
      const res = await fetch(`${BASE}${p}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "GET" ? undefined : "{}",
      });
      expect(res.status, `${method} ${p}`).toBe(401);
    }
  });

  it("redirects pages to the login screen but serves the public ones", async () => {
    for (const p of ["/", "/incidents", "/settings", "/team", "/oncall"]) {
      const res = await fetch(`${BASE}${p}`, { redirect: "manual" });
      expect(res.status, p).toBe(307);
      expect(res.headers.get("location"), p).toContain("/login");
    }
    expect((await fetch(`${BASE}/login`)).status).toBe(200);
    expect((await fetch(`${BASE}/status`)).status).toBe(200);
    expect((await fetch(`${BASE}/api/health`)).status).toBe(200);
  });

  it("a made-up session cookie is not a session", async () => {
    const forged = client("incidently_session=totally-made-up");
    expect((await forged.get("/api/search?q=payments")).status).toBe(401);
    // the proxy lets the request through, but the page itself checks and redirects
    const res = await fetch(`${BASE}/incidents`, { redirect: "manual", headers: { Cookie: forged.cookie } });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login");
  });

  it("setup is refused once someone can sign in", async () => {
    const res = await anon.post("/api/auth/setup", { name: "Mallory", email: "mallory@evil.dev", password: "hunter2hunter2" });
    expect(res.status).toBe(403);
    expect(await prisma.user.findUnique({ where: { email: "mallory@evil.dev" } })).toBeNull();
  });
});

describe("secrets never reach the browser", () => {
  it("no page ships password hashes, session hashes or acknowledge tokens", async () => {
    const live = await prisma.incident.findFirstOrThrow({ where: { status: { not: "resolved" } } });
    const page = await prisma.page.findFirst({ where: { ackToken: { not: null } }, omit: { ackToken: false } });
    const paths = ["/", "/team", "/profile", "/oncall", "/settings", "/incidents", `/incidents/${live.id}`, "/notifications"];
    for (const p of paths) {
      const res = await fetch(`${BASE}${p}`, { headers: { Cookie: admin.cookie } });
      expect(res.status, p).toBe(200);
      const html = await res.text();
      expect(html, `${p} leaks a password hash`).not.toContain("scrypt$");
      expect(html, `${p} leaks a field name`).not.toMatch(/passwordHash|tokenHash|keyHash/);
      if (page?.ackToken) expect(html, `${p} leaks an acknowledge token`).not.toContain(page.ackToken);
    }
  });
});

describe("sign-in", () => {
  it("rejects a wrong password with the same message as an unknown user", async () => {
    const wrong = await anon.post("/api/auth/login", { email: "maya@aiwyn.ai", password: "not-the-password" });
    const unknown = await anon.post("/api/auth/login", { email: "nobody@aiwyn.ai", password: "not-the-password" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error).toBe(unknown.body.error);
  });

  it("sets an HttpOnly, SameSite cookie and signing out ends the session", async () => {
    const res = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "dev@aiwyn.ai", password: PASSWORD }),
    });
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);

    const dev = client(setCookie.split(";")[0]);
    expect((await dev.get("/api/search?q=payments")).status).toBe(200);
    expect((await dev.post("/api/auth/logout")).status).toBe(200);
    expect((await dev.get("/api/search?q=payments")).status).toBe(401);
  });

  it("refuses state-changing requests from another origin", async () => {
    const res = await fetch(`${BASE}/api/incidents`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: admin.cookie, Origin: "https://evil.example" },
      body: JSON.stringify({ title: "CSRF", severity: "sev4" }),
    });
    expect(res.status).toBe(403);
    expect(await prisma.incident.count({ where: { title: "CSRF" } })).toBe(0);
  });
});

describe("roles", () => {
  it("observers can read but not change anything", async () => {
    expect((await observer.get("/api/search?q=payments")).status).toBe(200);
    expect((await observer.post("/api/incidents", { title: "Nope", severity: "sev4" })).status).toBe(403);
    const live = await prisma.incident.findFirstOrThrow({ where: { status: { not: "resolved" } } });
    expect((await observer.patch(`/api/incidents/${live.id}`, { status: "resolved" })).status).toBe(403);
    expect((await observer.post(`/api/incidents/${live.id}/notes`, { message: "hi" })).status).toBe(403);
    expect((await observer.post("/api/runbooks", { title: "x" })).status).toBe(403);
    expect((await observer.get("/api/apikeys")).status).toBe(403);
  });

  it("responders run incidents but cannot change configuration", async () => {
    expect((await responder.post("/api/users", { name: "X", email: "x@aiwyn.ai" })).status).toBe(403);
    expect((await responder.post("/api/apikeys", { name: "x" })).status).toBe(403);
    expect((await responder.post("/api/webhooks", { name: "x", url: "https://example.com" })).status).toBe(403);
    expect((await responder.post("/api/services", { name: "x" })).status).toBe(403);
    expect((await responder.post("/api/schedules", { name: "x" })).status).toBe(403);
    expect((await responder.post("/api/policies", { name: "x", levels: [] })).status).toBe(403);
    expect((await responder.get("/api/settings/jira")).status).toBe(403);
    expect((await responder.post("/api/settings/ingest-token")).status).toBe(403);
    expect((await responder.put("/api/checklist-templates/sev1", { name: "x", items: [] })).status).toBe(403);
  });

  it("actions are attributed to whoever is signed in, and the request cannot say otherwise", async () => {
    const glenn = await prisma.user.findUniqueOrThrow({ where: { email: "glenn.thimmes@aiwyn.ai" } });
    const maya = await prisma.user.findUniqueOrThrow({ where: { email: "maya@aiwyn.ai" } });
    const { status, body } = await responder.post("/api/incidents", {
      title: "Attribution test",
      severity: "sev4",
      actorId: glenn.id, // ignored
    });
    expect(status).toBe(201);
    const inc = await prisma.incident.findUniqueOrThrow({
      where: { id: body.id },
      include: { roles: true, events: { orderBy: { createdAt: "asc" } } },
    });
    expect(inc.roles.find((r: any) => r.role === "commander").userId).toBe(maya.id);
    expect(inc.events[0].message).toBe("Incident declared (SEV4) by Maya Rodriguez");
    expect(inc.events[0].userId).toBe(maya.id);

    await responder.post(`/api/incidents/${inc.id}/notes`, { message: "who wrote this", actorId: glenn.id });
    const note = await prisma.incidentEvent.findFirstOrThrow({ where: { incidentId: inc.id, message: "who wrote this" } });
    expect(note.userId).toBe(maya.id);
  });
});

describe("incident handling", () => {
  let incidentId = "";

  it("validates status, severity and ids", async () => {
    const { body } = await responder.post("/api/incidents", { title: "Validation test", severity: "sev3" });
    incidentId = body.id;
    expect((await responder.post("/api/incidents", { title: "x", severity: "sev9" })).status).toBe(400);
    expect((await responder.patch(`/api/incidents/${incidentId}`, { status: "banana" })).status).toBe(400);
    expect((await responder.patch(`/api/incidents/${incidentId}`, { severity: "critical" })).status).toBe(400);
    expect((await responder.patch("/api/incidents/does-not-exist", { status: "resolved" })).status).toBe(404);
    expect((await responder.post("/api/incidents/does-not-exist/notes", { message: "x" })).status).toBe(404);
    expect((await responder.post("/api/pages/does-not-exist/ack")).status).toBe(404);
    expect((await responder.post("/api/incidents", { title: "x", severity: "sev3", serviceId: "nope" })).status).toBe(404);
  });

  it("an incident without a service pages the default policy", async () => {
    const pages = await prisma.page.findMany({ where: { incidentId }, include: { user: true } });
    expect(pages).toHaveLength(1);
    expect(pages[0].level).toBe(1);
  });

  it("pages a specific person on request, once", async () => {
    const priya = await prisma.user.findUniqueOrThrow({ where: { email: "priya@aiwyn.ai" } });
    const first = await responder.post(`/api/incidents/${incidentId}/pages`, { userId: priya.id });
    expect(first.status).toBe(201);
    const again = await responder.post(`/api/incidents/${incidentId}/pages`, { userId: priya.id });
    expect(again.status).toBe(400);
    expect(again.body.error).toMatch(/already has an unacknowledged page/);
    const page = await prisma.page.findFirstOrThrow({ where: { incidentId, userId: priya.id } });
    expect(page.level).toBe(0);
    expect(await prisma.notification.count({ where: { pageId: page.id } })).toBeGreaterThan(0);
  });

  it("the acknowledge link works without signing in, by POST only", async () => {
    const page = await prisma.page.findFirstOrThrow({
      where: { incidentId, status: "pending" },
      include: { user: true },
      omit: { ackToken: false },
    });
    // viewing the link does not acknowledge (mail scanners pre-fetch links)
    const view = await fetch(`${BASE}/ack/${page.ackToken}`);
    expect(view.status).toBe(200);
    expect((await prisma.page.findUniqueOrThrow({ where: { id: page.id } })).status).toBe("pending");

    const res = await anon.post(`/api/ack/${page.ackToken}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("acknowledged");
    const fresh = await prisma.page.findUniqueOrThrow({ where: { id: page.id } });
    expect(fresh.ackedVia).toBe("link");
    expect((await anon.post("/api/ack/not-a-real-token")).status).toBe(404);
  });

  it("internal incidents stay off the public status page", async () => {
    const title = "Secret payroll investigation";
    const { body } = await responder.post("/api/incidents", { title, severity: "sev3", visibility: "internal" });
    expect(body.visibility).toBe("internal");
    expect(await (await fetch(`${BASE}/status`)).text()).not.toContain(title);

    await responder.patch(`/api/incidents/${body.id}`, { visibility: "public" });
    expect(await (await fetch(`${BASE}/status`)).text()).toContain(title);
    await responder.patch(`/api/incidents/${body.id}`, { status: "resolved" });
  });

  it("edits details, reopens after resolve", async () => {
    const edited = await responder.patch(`/api/incidents/${incidentId}`, { title: "Renamed incident", summary: "now with a summary" });
    expect(edited.body).toMatchObject({ title: "Renamed incident", summary: "now with a summary" });

    expect((await responder.patch(`/api/incidents/${incidentId}`, { status: "resolved" })).body.resolvedAt).not.toBeNull();
    const reopened = await responder.patch(`/api/incidents/${incidentId}`, { status: "investigating" });
    expect(reopened.body).toMatchObject({ status: "investigating", resolvedAt: null });
    await responder.patch(`/api/incidents/${incidentId}`, { status: "resolved" });
  });

  it("phone webhooks are closed unless Twilio is configured", async () => {
    const res = await fetch(`${BASE}/api/twilio/sms`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "From=%2B15555550101&Body=ACK",
    });
    expect([403, 503]).toContain(res.status);
  });
});

describe("team administration", () => {
  let newId = "";
  let inviteLink = "";

  it("adds a person and returns a one-time set-password link", async () => {
    const res = await admin.post("/api/users", {
      name: "Nina New",
      email: "Nina.New@aiwyn.ai",
      phone: "+1 (303) 555-0177",
      role: "responder",
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email: "nina.new@aiwyn.ai", role: "responder" });
    expect(res.body.inviteLink).toMatch(/\/set-password\/.+/);
    newId = res.body.id;
    inviteLink = res.body.inviteLink;
    const row = await prisma.user.findUniqueOrThrow({ where: { id: newId }, omit: { passwordHash: false } });
    expect(row.phone).toBe("+13035550177");
    expect(row.passwordHash).toBeNull();
  });

  it("rejects duplicates and malformed input", async () => {
    expect((await admin.post("/api/users", { name: "Dup", email: "nina.new@aiwyn.ai" })).status).toBe(409);
    expect((await admin.post("/api/users", { name: "Bad", email: "not-an-email" })).status).toBe(400);
    expect((await admin.post("/api/users", { name: "Bad", email: "bad@aiwyn.ai", phone: "555-1234" })).status).toBe(400);
    expect((await admin.post("/api/users", { name: "Bad", email: "bad2@aiwyn.ai", role: "root" })).status).toBe(400);
  });

  it("the invited person sets a password, is signed in, and the link dies", async () => {
    const token = inviteLink.split("/set-password/")[1];
    expect((await anon.post("/api/auth/password", { token, password: "short" })).status).toBe(400);
    const res = await fetch(`${BASE}/api/auth/password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password: "nina's long password" }),
    });
    expect(res.status).toBe(200);
    const nina = client((res.headers.get("set-cookie") ?? "").split(";")[0]);
    expect((await nina.get("/api/search?q=payments")).status).toBe(200);
    expect((await anon.post("/api/auth/password", { token, password: "another long password" })).status).toBe(410);
    await signIn("nina.new@aiwyn.ai", "nina's long password");
  });

  it("changing your own password needs the current one", async () => {
    const nina = await signIn("nina.new@aiwyn.ai", "nina's long password");
    expect((await nina.patch("/api/profile", { currentPassword: "wrong", newPassword: "a brand new password" })).status).toBe(403);
    expect((await nina.patch("/api/profile", { currentPassword: "nina's long password", newPassword: "a brand new password" })).status).toBe(200);
    // the change signs out every other session, including the one that made it
    expect((await nina.get("/api/search?q=payments")).status).toBe(401);
    const fresh = await signIn("nina.new@aiwyn.ai", "a brand new password");
    expect((await fresh.patch("/api/profile", { phone: "not a phone" })).status).toBe(400);
    expect((await fresh.patch("/api/profile", { phone: "+13035550188", timezone: "America/New_York" })).status).toBe(200);
  });

  it("deactivating someone signs them out and stops them signing in", async () => {
    const nina = await signIn("nina.new@aiwyn.ai", "a brand new password");
    expect((await admin.patch(`/api/users/${newId}`, { active: false })).body.active).toBe(false);
    expect((await nina.get("/api/search?q=payments")).status).toBe(401);
    expect((await anon.post("/api/auth/login", { email: "nina.new@aiwyn.ai", password: "a brand new password" })).status).toBe(401);
    expect((await admin.post(`/api/users/${newId}/invite`)).status).toBe(400);
    expect((await admin.patch(`/api/users/${newId}`, { active: true })).body.active).toBe(true);
  });

  it("protects the last admin and your own account", async () => {
    const glenn = await prisma.user.findUniqueOrThrow({ where: { email: "glenn.thimmes@aiwyn.ai" } });
    const demote = await admin.patch(`/api/users/${glenn.id}`, { role: "responder" });
    expect(demote.status).toBe(400);
    expect(demote.body.error).toMatch(/only active admin/);
    expect((await admin.patch(`/api/users/${glenn.id}`, { active: false })).status).toBe(400);

    // with a second admin, demotion is allowed — but still not self-deactivation
    await admin.patch(`/api/users/${newId}`, { role: "admin" });
    expect((await admin.patch(`/api/users/${glenn.id}`, { active: false })).body.error).toMatch(/your own account/);
    await admin.patch(`/api/users/${newId}`, { role: "responder" });
  });

  it("records configuration changes in the audit log", async () => {
    const actions = (await prisma.auditLog.findMany()).map((a: any) => a.action);
    expect(actions).toContain("user.created");
    expect(actions).toContain("user.updated");
    expect(actions).toContain("user.password_set");
  });
});

describe("services, schedules and escalation policies", () => {
  let serviceId = "";
  let scheduleId = "";
  let policyId = "";

  it("creates a schedule whose rotation is on call immediately", async () => {
    const [dev, sarah] = await Promise.all(
      ["dev@aiwyn.ai", "sarah@aiwyn.ai"].map((email) => prisma.user.findUniqueOrThrow({ where: { email } })),
    );
    const res = await admin.post("/api/schedules", { name: "Data Team", rotationDays: 7, memberIds: [dev.id, sarah.id] });
    expect(res.status).toBe(201);
    scheduleId = res.body.id;
    const { whoIsOnCall } = await import("@/lib/escalation");
    expect((await whoIsOnCall(scheduleId))?.id).toBe(dev.id);

    // reorder: sarah first, restart the rotation
    const put = await admin.put(`/api/schedules/${scheduleId}`, {
      name: "Data Team",
      rotationDays: 1,
      memberIds: [sarah.id, dev.id],
      rotationStart: new Date().toISOString(),
    });
    expect(put.status).toBe(200);
    expect((await whoIsOnCall(scheduleId))?.id).toBe(sarah.id);

    expect((await admin.post("/api/schedules", { name: "Dupes", memberIds: [dev.id, dev.id] })).status).toBe(400);
    expect((await admin.post("/api/schedules", { name: "Ghost", memberIds: ["nope"] })).status).toBe(400);
  });

  it("creates and edits an escalation policy, validating every level", async () => {
    const james = await prisma.user.findUniqueOrThrow({ where: { email: "james@aiwyn.ai" } });
    expect((await admin.post("/api/policies", { name: "Empty", levels: [] })).status).toBe(400);
    expect((await admin.post("/api/policies", { name: "No targets", levels: [{ delayMinutes: 5, targets: [] }] })).status).toBe(400);
    expect(
      (await admin.post("/api/policies", { name: "Ghost", levels: [{ delayMinutes: 5, targets: [{ userId: "nope" }] }] })).status,
    ).toBe(400);

    const res = await admin.post("/api/policies", {
      name: "Data Escalation",
      repeatCount: 2,
      levels: [
        { delayMinutes: 3, targets: [{ scheduleId }] },
        { delayMinutes: 7, targets: [{ userId: james.id }] },
      ],
    });
    expect(res.status).toBe(201);
    policyId = res.body.id;
    const stored = await prisma.escalationPolicy.findUniqueOrThrow({
      where: { id: policyId },
      include: { levels: { orderBy: { levelNumber: "asc" }, include: { targets: true } } },
    });
    expect(stored.repeatCount).toBe(2);
    expect(stored.levels.map((l: any) => [l.levelNumber, l.delayMinutes])).toEqual([[1, 3], [2, 7]]);

    const put = await admin.put(`/api/policies/${policyId}`, {
      name: "Data Escalation",
      repeatCount: 1,
      levels: [{ delayMinutes: 4, targets: [{ scheduleId }, { userId: james.id }] }],
    });
    expect(put.status).toBe(200);
    expect(await prisma.escalationLevel.count({ where: { policyId } })).toBe(1);
    expect(await prisma.escalationTarget.count({ where: { level: { policyId } } })).toBe(2);
  });

  it("creates a service on that policy; declaring pages the new rotation", async () => {
    const res = await admin.post("/api/services", {
      name: "Data Warehouse",
      tier: 2,
      description: "Nightly loads",
      escalationPolicyId: policyId,
    });
    expect(res.status).toBe(201);
    expect(res.body.slug).toBe("data-warehouse");
    serviceId = res.body.id;
    expect((await admin.post("/api/services", { name: "Data Warehouse" })).status).toBe(400);
    expect((await admin.patch(`/api/services/${serviceId}`, { tier: 7 })).status).toBe(400);
    expect((await admin.patch(`/api/services/${serviceId}`, { ownerTeam: "Data" })).body.ownerTeam).toBe("Data");

    const declared = await responder.post("/api/incidents", { title: "Loads failing", severity: "sev2", serviceId });
    const pages = await prisma.page.findMany({ where: { incidentId: declared.body.id }, include: { user: true } });
    expect(pages.map((p: any) => p.user.email).sort()).toEqual(["james@aiwyn.ai", "sarah@aiwyn.ai"]);
    await responder.patch(`/api/incidents/${declared.body.id}`, { status: "resolved" });
  });

  it("refuses to delete things that are still in use, with a reason", async () => {
    const svc = await admin.del(`/api/services/${serviceId}`);
    expect(svc.status).toBe(400);
    expect(svc.body.error).toMatch(/incident\(s\) in its history/);
    const pol = await admin.del(`/api/policies/${policyId}`);
    expect(pol.status).toBe(400);
    expect(pol.body.error).toMatch(/still covers: Data Warehouse/);
    const sch = await admin.del(`/api/schedules/${scheduleId}`);
    expect(sch.status).toBe(400);
    expect(sch.body.error).toMatch(/still used by: Data Escalation/);
  });

  it("deletes unused ones and manages the default policy", async () => {
    const tmpPolicy = await admin.post("/api/policies", {
      name: "Temporary",
      levels: [{ delayMinutes: 5, targets: [{ scheduleId }] }],
    });
    expect((await admin.put("/api/settings/default-policy", { policyId: tmpPolicy.body.id })).body.policyId).toBe(tmpPolicy.body.id);
    expect((await admin.del(`/api/policies/${tmpPolicy.body.id}`)).status).toBe(200);
    // deleting the default policy clears the setting rather than leaving a dangling id
    expect(await prisma.setting.findUnique({ where: { key: "default_escalation_policy" } })).toBeNull();
    expect((await admin.put("/api/settings/default-policy", { policyId: "nope" })).status).toBe(404);

    const tmpService = await admin.post("/api/services", { name: "Throwaway" });
    expect((await admin.del(`/api/services/${tmpService.body.id}`)).status).toBe(200);
  });

  it("ending an override returns the schedule to its rotation", async () => {
    const james = await prisma.user.findUniqueOrThrow({ where: { email: "james@aiwyn.ai" } });
    const { whoIsOnCall } = await import("@/lib/escalation");
    const before = await whoIsOnCall(scheduleId);
    const over = await responder.post(`/api/schedules/${scheduleId}/override`, { userId: james.id, hours: 4 });
    expect((await whoIsOnCall(scheduleId))?.id).toBe(james.id);
    expect((await responder.del(`/api/shifts/${over.body.shift.id}`)).status).toBe(200);
    expect((await whoIsOnCall(scheduleId))?.id).toBe(before?.id);
  });
});

describe("settings", () => {
  it("replaces a checklist template; new incidents get it", async () => {
    const res = await admin.put("/api/checklist-templates/sev4", { name: "SEV4 custom", items: ["Step one", "  ", "Step two"] });
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual(["Step one", "Step two"]);
    expect((await admin.put("/api/checklist-templates/sev7", { name: "x", items: [] })).status).toBe(400);

    const declared = await responder.post("/api/incidents", { title: "Checklist test", severity: "sev4" });
    const items = await prisma.checklistItem.findMany({ where: { incidentId: declared.body.id }, orderBy: { order: "asc" } });
    expect(items.map((i: any) => i.text)).toEqual(["Step one", "Step two"]);
    await responder.patch(`/api/incidents/${declared.body.id}`, { status: "resolved" });
  });

  it("rotating the ingest token locks out the old one", async () => {
    const { getIngestToken } = await import("@/lib/alerts");
    const old = await getIngestToken();
    const send = (token: string) =>
      fetch(`${BASE}/api/ingest`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ title: "Token rotation probe", severity: "info" }),
      });
    expect((await send(old)).status).toBe(202);

    const rotated = await admin.post("/api/settings/ingest-token");
    expect(rotated.status).toBe(200);
    expect(rotated.body.token).not.toBe(old);
    expect((await send(old)).status).toBe(401);
    expect((await send(rotated.body.token)).status).toBe(202);
  });
});
