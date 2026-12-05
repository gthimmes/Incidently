/**
 * Provider integration tests with the network mocked: inbound Twilio
 * webhooks (SMS reply + voice keypress), Slack bot mode, SMTP email,
 * Google sign-in, Jira status sync, and the production guards.
 */
import { beforeAll, afterAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import crypto from "crypto";
import { NextRequest } from "next/server";
import { initTestDb, cleanupTestDb, wipeAll } from "./test-db";

const sendMail = vi.fn();
vi.mock("nodemailer", () => ({
  default: { createTransport: vi.fn(() => ({ sendMail })) },
}));

/* eslint-disable @typescript-eslint/no-explicit-any */
let prisma: any;
let actions: any, notify: any, slack: any, sso: any, jira: any, config: any, webhooks: any, ops: any, esc: any;
let smsRoute: any, voiceRoute: any;
let dbFile: string;

const ENV_KEYS = [
  "APP_URL", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER",
  "SMTP_URL", "EMAIL_FROM", "SLACK_BOT_TOKEN", "SLACK_CHANNEL", "SLACK_WEBHOOK_URL",
  "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "SSO_ALLOWED_DOMAIN", "SSO_AUTO_PROVISION", "SSO_DEFAULT_ROLE",
  "ENABLE_DEMO_TOOLS", "WEBHOOK_ALLOW_PRIVATE",
];
const realNodeEnv = process.env.NODE_ENV;
const setNodeEnv = (v: string | undefined) => {
  (process.env as Record<string, string | undefined>).NODE_ENV = v;
};

beforeAll(async () => {
  dbFile = initTestDb("integrations");
  ({ prisma } = await import("@/lib/db"));
  actions = await import("@/lib/actions");
  notify = await import("@/lib/notify");
  slack = await import("@/lib/slack");
  sso = await import("@/lib/sso");
  jira = await import("@/lib/jira");
  config = await import("@/lib/config");
  webhooks = await import("@/lib/webhooks");
  ops = await import("@/lib/ops");
  esc = await import("@/lib/escalation");
  smsRoute = await import("@/app/api/twilio/sms/route");
  voiceRoute = await import("@/app/api/twilio/voice/[token]/route");
});

afterAll(async () => {
  await prisma.$disconnect();
  cleanupTestDb(dbFile);
});

beforeEach(async () => {
  for (const k of ENV_KEYS) delete process.env[k];
  sendMail.mockReset();
  await wipeAll(prisma);
});

afterEach(() => {
  for (const k of ENV_KEYS) delete process.env[k];
  setNodeEnv(realNodeEnv);
  vi.unstubAllGlobals();
});

/** One on-call person (alice), a one-level policy, a service, and an open incident paging her. */
async function pagedIncident(severity = "sev1") {
  const alice = await prisma.user.create({ data: { name: "Alice", email: "alice@test.dev", phone: "+15550001111" } });
  const policy = await prisma.escalationPolicy.create({ data: { name: "P" } });
  const level = await prisma.escalationLevel.create({ data: { policyId: policy.id, levelNumber: 1, delayMinutes: 5 } });
  await prisma.escalationTarget.create({ data: { levelId: level.id, userId: alice.id } });
  const service = await prisma.service.create({ data: { name: "API", slug: "api", tier: 1, escalationPolicyId: policy.id } });
  const incident = await actions.declareIncident({ title: "API down", severity, serviceId: service.id });
  const page = await prisma.page.findFirstOrThrow({ where: { incidentId: incident.id }, omit: { ackToken: false } });
  return { alice, service, incident, page };
}

// ─── Twilio inbound ─────────────────────────────────────────────────────────

const TWILIO_TOKEN = "twilio-secret";
const BASE = "https://incidents.example.com";

function twilioRequest(path: string, params: Record<string, string>, opts: { sign?: boolean; token?: string } = {}) {
  const url = `${BASE}${path}`;
  const data = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k], url);
  const signature = crypto.createHmac("sha1", opts.token ?? TWILIO_TOKEN).update(data).digest("base64");
  return new NextRequest(url, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...(opts.sign === false ? {} : { "x-twilio-signature": signature }),
    },
    body: new URLSearchParams(params).toString(),
  });
}

describe("Twilio SMS replies", () => {
  beforeEach(() => {
    process.env.APP_URL = BASE;
    process.env.TWILIO_AUTH_TOKEN = TWILIO_TOKEN;
  });
  const post = (params: Record<string, string>, opts = {}) =>
    smsRoute.POST(twilioRequest("/api/twilio/sms", params, opts), { params: Promise.resolve({}) });

  it("ACK from the paged person's phone acknowledges the page", async () => {
    const { page, incident } = await pagedIncident();
    const res = await post({ From: "+15550001111", Body: "Ack" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/xml");
    expect(await res.text()).toContain(`Acknowledged INC-${incident.number}`);
    const fresh = await prisma.page.findUniqueOrThrow({ where: { id: page.id } });
    expect(fresh).toMatchObject({ status: "acknowledged", ackedVia: "sms" });
  });

  it("rejects unsigned and wrongly signed requests without acknowledging", async () => {
    const { page } = await pagedIncident();
    expect((await post({ From: "+15550001111", Body: "ACK" }, { sign: false })).status).toBe(403);
    expect((await post({ From: "+15550001111", Body: "ACK" }, { token: "attacker-guess" })).status).toBe(403);
    expect((await prisma.page.findUniqueOrThrow({ where: { id: page.id } })).status).toBe("pending");
  });

  it("ignores unknown numbers and unrelated messages", async () => {
    const { page } = await pagedIncident();
    expect(await (await post({ From: "+19998887777", Body: "ACK" })).text()).toContain("not registered");
    expect(await (await post({ From: "+15550001111", Body: "what is going on?" })).text()).toContain("Reply ACK");
    expect((await prisma.page.findUniqueOrThrow({ where: { id: page.id } })).status).toBe("pending");
  });

  it("is closed entirely when Twilio is not configured", async () => {
    delete process.env.TWILIO_AUTH_TOKEN;
    expect((await post({ From: "+15550001111", Body: "ACK" })).status).toBe(503);
  });
});

describe("Twilio voice calls", () => {
  beforeEach(() => {
    process.env.APP_URL = BASE;
    process.env.TWILIO_AUTH_TOKEN = TWILIO_TOKEN;
  });
  const post = (token: string, params: Record<string, string>) =>
    voiceRoute.POST(twilioRequest(`/api/twilio/voice/${token}`, params), { params: Promise.resolve({ token }) });

  it("reads the incident and asks for a keypress", async () => {
    const { page, incident } = await pagedIncident();
    const xml = await (await post(page.ackToken, { CallSid: "CA1" })).text();
    expect(xml).toContain(`incident ${incident.number}`);
    expect(xml).toContain("API down");
    expect(xml).toContain("Press 1 to acknowledge");
    expect(xml).toContain(`${BASE}/api/twilio/voice/${page.ackToken}`);
  });

  it("pressing 1 acknowledges; any other key does not", async () => {
    const { page } = await pagedIncident();
    expect(await (await post(page.ackToken, { CallSid: "CA1", Digits: "5" })).text()).toContain("Not acknowledged");
    expect((await prisma.page.findUniqueOrThrow({ where: { id: page.id } })).status).toBe("pending");
    expect(await (await post(page.ackToken, { CallSid: "CA1", Digits: "1" })).text()).toContain("Acknowledged");
    expect(await prisma.page.findUniqueOrThrow({ where: { id: page.id } })).toMatchObject({
      status: "acknowledged",
      ackedVia: "voice",
    });
  });

  it("with APP_URL set, outbound calls point Twilio at the interactive script", async () => {
    process.env.TWILIO_ACCOUNT_SID = "AC1";
    process.env.TWILIO_FROM_NUMBER = "+15559990000";
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ sid: "CA9" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const { page } = await pagedIncident("sev1");
    const call = fetchMock.mock.calls.find(([url]: any) => String(url).includes("Calls.json")) as any;
    expect(call).toBeTruthy();
    const form = new URLSearchParams(call[1].body.toString());
    expect(form.get("Url")).toBe(`${BASE}/api/twilio/voice/${page.ackToken}`);
    expect(form.get("Twiml")).toBeNull();
    const voice = await prisma.notification.findFirstOrThrow({ where: { pageId: page.id, channel: "voice" } });
    expect(voice).toMatchObject({ status: "sent", provider: "twilio", providerId: "CA9" });
  });
});

// ─── Delivery failures ──────────────────────────────────────────────────────

describe("delivery failures", () => {
  it("says so on the timeline when every channel to a person fails", async () => {
    process.env.TWILIO_ACCOUNT_SID = "AC1";
    process.env.TWILIO_AUTH_TOKEN = "t";
    process.env.TWILIO_FROM_NUMBER = "+15559990000";
    process.env.SMTP_URL = "smtp://localhost:2525";
    sendMail.mockRejectedValue(new Error("connection refused"));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));

    const { incident, page } = await pagedIncident();
    const notes = await prisma.notification.findMany({ where: { pageId: page.id } });
    expect(notes.every((n: any) => n.status === "failed")).toBe(true);
    expect(notes.find((n: any) => n.channel === "email").error).toContain("connection refused");
    const events = await prisma.incidentEvent.findMany({ where: { incidentId: incident.id } });
    expect(events.some((e: any) => e.message.includes("Could not reach Alice on any channel"))).toBe(true);
  });
});

// ─── SMTP ───────────────────────────────────────────────────────────────────

describe("email over SMTP", () => {
  it("sends page emails through SMTP with a subject and the acknowledge link", async () => {
    process.env.SMTP_URL = "smtps://u:p@smtp.example.com:465";
    process.env.EMAIL_FROM = "Incidently <incidents@example.com>";
    process.env.APP_URL = BASE;
    sendMail.mockResolvedValue({ messageId: "<abc@example.com>" });

    const { page, incident } = await pagedIncident();
    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0];
    expect(mail.from).toBe("Incidently <incidents@example.com>");
    expect(mail.to).toBe("alice@test.dev");
    expect(mail.subject).toBe(`[PAGE] SEV1 INC-${incident.number}: API down`);
    expect(mail.text).toContain(`${BASE}/ack/${page.ackToken}`);
    const row = await prisma.notification.findFirstOrThrow({ where: { pageId: page.id, channel: "email" } });
    expect(row).toMatchObject({ status: "sent", provider: "smtp", providerId: "<abc@example.com>" });
  });

  it("stays simulated when SMTP is not configured", async () => {
    const result = await notify.sendEmail({ to: "x@test.dev", subject: "Hi", text: "Hello" });
    expect(result).toEqual({ delivered: false, status: "simulated" });
    expect(sendMail).not.toHaveBeenCalled();
  });
});

// ─── Slack ──────────────────────────────────────────────────────────────────

describe("Slack bot mode", () => {
  function slackFetch(overrides: Record<string, any> = {}) {
    const calls: { method: string; args: URLSearchParams }[] = [];
    const mock = vi.fn(async (url: any, init: any) => {
      const method = String(url).split("/api/")[1];
      calls.push({ method, args: new URLSearchParams(init.body.toString()) });
      const body =
        overrides[method] ??
        (method === "conversations.create"
          ? { ok: true, channel: { id: "C123", name: new URLSearchParams(init.body.toString()).get("name") } }
          : method === "users.lookupByEmail"
            ? { ok: true, user: { id: "U1" } }
            : { ok: true });
      return new Response(JSON.stringify(typeof body === "function" ? body(calls) : body), { status: 200 });
    });
    vi.stubGlobal("fetch", mock);
    return calls;
  }

  it("opens a channel per incident, invites the paged responder, and posts in both places", async () => {
    process.env.SLACK_BOT_TOKEN = "xoxb-test";
    process.env.SLACK_CHANNEL = "#incidents";
    const calls = slackFetch();
    const { incident } = await pagedIncident();

    const fresh = await prisma.incident.findUniqueOrThrow({ where: { id: incident.id } });
    expect(fresh.slackChannelId).toBe("C123");
    expect(fresh.slackChannel).toBe(`#inc-${incident.number}-api-down`);

    expect(calls.find((c) => c.method === "conversations.create")!.args.get("name")).toBe(`inc-${incident.number}-api-down`);
    expect(calls.find((c) => c.method === "users.lookupByEmail")!.args.get("email")).toBe("alice@test.dev");
    expect(calls.find((c) => c.method === "conversations.invite")!.args.get("users")).toBe("U1");
    const posts = calls.filter((c) => c.method === "chat.postMessage").map((c) => c.args.get("channel"));
    expect(posts).toEqual(["#incidents", "C123"]);
  });

  it("a Slack outage never blocks declaring an incident", async () => {
    process.env.SLACK_BOT_TOKEN = "xoxb-test";
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("slack is down"); }));
    const { incident, page } = await pagedIncident();
    expect(page.status).toBe("pending"); // paging still happened
    const fresh = await prisma.incident.findUniqueOrThrow({ where: { id: incident.id } });
    expect(fresh.slackChannel).toBeNull();
    const failed = await prisma.notification.findFirstOrThrow({ where: { channel: "slack" } });
    expect(failed).toMatchObject({ status: "failed" });
    expect(failed.error).toContain("slack is down");
  });

  it("builds safe channel names", () => {
    expect(slack.incidentChannelName(1042, "Checkout 5xx @ 40% — URGENT!!")).toBe("inc-1042-checkout-5xx-40-urgent");
    expect(slack.incidentChannelName(7, "!!!")).toBe("inc-7");
    expect(slack.incidentChannelName(7, "a".repeat(200)).length).toBeLessThanOrEqual(80);
  });

  it("without any Slack configuration no channel is claimed", async () => {
    const { incident } = await pagedIncident();
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: incident.id } })).slackChannel).toBeNull();
    expect(slack.slackMode()).toBe("simulator");
  });
});

// ─── Google sign-in ─────────────────────────────────────────────────────────

describe("Google sign-in", () => {
  function idToken(claims: Record<string, unknown>) {
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    return `${b64({ alg: "RS256" })}.${b64(claims)}.signature`;
  }
  function mockGoogle(claims: Record<string, unknown>) {
    const mock = vi.fn(async () => new Response(JSON.stringify({ id_token: idToken(claims) }), { status: 200 }));
    vi.stubGlobal("fetch", mock);
    return mock;
  }
  const claims = (over: Record<string, unknown> = {}) => ({
    iss: "https://accounts.google.com",
    aud: "client-123",
    exp: Math.floor(Date.now() / 1000) + 600,
    email: "Pat.Person@aiwyn.ai",
    email_verified: true,
    hd: "aiwyn.ai",
    name: "Pat Person",
    ...over,
  });

  beforeEach(() => {
    process.env.APP_URL = BASE;
    process.env.GOOGLE_CLIENT_ID = "client-123";
    process.env.GOOGLE_CLIENT_SECRET = "secret";
    process.env.SSO_ALLOWED_DOMAIN = "aiwyn.ai";
  });

  it("builds the authorization URL with state, callback and domain hint", () => {
    const url = new URL(sso.googleAuthUrl("state-abc"));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/google/callback`);
    expect(url.searchParams.get("state")).toBe("state-abc");
    expect(url.searchParams.get("hd")).toBe("aiwyn.ai");
    expect(url.searchParams.get("scope")).toContain("email");
  });

  it("the first person in becomes admin; later arrivals get the default role", async () => {
    const fetchMock = mockGoogle(claims());
    const first = await sso.completeGoogleLogin("code-1");
    expect("userId" in first).toBe(true);
    const pat = await prisma.user.findUniqueOrThrow({ where: { email: "pat.person@aiwyn.ai" } });
    expect(pat).toMatchObject({ role: "admin", name: "Pat Person" });
    const sent = new URLSearchParams((fetchMock.mock.calls[0] as any)[1].body.toString());
    expect(sent.get("code")).toBe("code-1");
    expect(sent.get("grant_type")).toBe("authorization_code");

    mockGoogle(claims({ email: "sam@aiwyn.ai", name: "Sam" }));
    await sso.completeGoogleLogin("code-2");
    expect((await prisma.user.findUniqueOrThrow({ where: { email: "sam@aiwyn.ai" } })).role).toBe("responder");
  });

  it("signs an existing user in without changing their role", async () => {
    const existing = await prisma.user.create({ data: { name: "Pat", email: "pat.person@aiwyn.ai", role: "observer" } });
    mockGoogle(claims());
    expect(await sso.completeGoogleLogin("code")).toEqual({ userId: existing.id });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: existing.id } })).role).toBe("observer");
  });

  it("refuses outsiders, deactivated users, and unknown users when auto-provisioning is off", async () => {
    mockGoogle(claims({ email: "eve@gmail.com", hd: undefined }));
    expect(await sso.completeGoogleLogin("code")).toEqual({ error: "only @aiwyn.ai accounts may sign in" });
    expect(await prisma.user.count()).toBe(0);

    await prisma.user.create({ data: { name: "Gone", email: "gone@aiwyn.ai", active: false } });
    mockGoogle(claims({ email: "gone@aiwyn.ai" }));
    expect(await sso.completeGoogleLogin("code")).toEqual({ error: "your account has been deactivated" });

    process.env.SSO_AUTO_PROVISION = "0";
    mockGoogle(claims({ email: "new@aiwyn.ai" }));
    expect((await sso.completeGoogleLogin("code") as any).error).toMatch(/ask an admin/);
    expect(await prisma.user.findUnique({ where: { email: "new@aiwyn.ai" } })).toBeNull();
  });

  it("fails closed when Google rejects the code", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 400 })));
    expect(await sso.completeGoogleLogin("bad")).toEqual({ error: "Google rejected the sign-in" });
  });
});

// ─── Jira status sync ───────────────────────────────────────────────────────

describe("Jira status sync", () => {
  async function linkedItem() {
    const incident = await prisma.incident.create({ data: { number: 5001, title: "T", severity: "sev2" } });
    const item = await prisma.actionItem.create({ data: { incidentId: incident.id, title: "Add alerting" } });
    await prisma.jiraLink.create({
      data: { issueKey: "OPS-7", issueUrl: "https://x.atlassian.net/browse/OPS-7", issueStatus: "To Do", actionItemId: item.id, incidentId: incident.id },
    });
    return { incident, item };
  }
  const jiraStatus = (name: string, category: string) =>
    vi.fn(async () => new Response(JSON.stringify({ fields: { status: { name, statusCategory: { key: category } } } }), { status: 200 }));

  it("does nothing in mock mode", async () => {
    await linkedItem();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await jira.syncJiraLinks()).toEqual({ checked: 0, closed: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("updates the stored status, and closes the action item when Jira says done", async () => {
    const { item, incident } = await linkedItem();
    await jira.saveJiraConfig({ baseUrl: "https://x.atlassian.net", email: "a@b.c", apiToken: "t", mockMode: false });

    vi.stubGlobal("fetch", jiraStatus("In Progress", "indeterminate"));
    expect(await jira.syncJiraLinks()).toEqual({ checked: 1, closed: 0 });
    expect((await prisma.jiraLink.findFirstOrThrow()).issueStatus).toBe("In Progress");
    expect((await prisma.actionItem.findUniqueOrThrow({ where: { id: item.id } })).status).toBe("open");

    vi.stubGlobal("fetch", jiraStatus("Done", "done"));
    expect(await jira.syncJiraLinks()).toEqual({ checked: 1, closed: 1 });
    expect((await prisma.actionItem.findUniqueOrThrow({ where: { id: item.id } })).status).toBe("done");
    const event = await prisma.incidentEvent.findFirstOrThrow({ where: { incidentId: incident.id } });
    expect(event.message).toContain("OPS-7 is Done in Jira");

    // closed items are not polled again
    expect(await jira.syncJiraLinks()).toEqual({ checked: 0, closed: 0 });
  });

  it("survives Jira being unreachable", async () => {
    await linkedItem();
    await jira.saveJiraConfig({ baseUrl: "https://x.atlassian.net", email: "a@b.c", apiToken: "t", mockMode: false });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("timeout"); }));
    expect(await jira.syncJiraLinks()).toEqual({ checked: 0, closed: 0 });
  });
});

// ─── Production guards ──────────────────────────────────────────────────────

describe("production guards", () => {
  it("demo tooling is off in production unless explicitly enabled", () => {
    setNodeEnv("production");
    expect(config.demoToolsEnabled()).toBe(false);
    process.env.ENABLE_DEMO_TOOLS = "1";
    expect(config.demoToolsEnabled()).toBe(true);
    setNodeEnv("development");
    delete process.env.ENABLE_DEMO_TOOLS;
    expect(config.demoToolsEnabled()).toBe(true);
  });

  it("refuses webhook targets on private, loopback and metadata addresses in production", async () => {
    setNodeEnv("production");
    for (const url of [
      "http://127.0.0.1:8080/hook",
      "http://localhost/hook",
      "http://10.1.2.3/hook",
      "http://192.168.1.10/hook",
      "http://172.20.0.5/hook",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]/hook",
    ]) {
      expect(await webhooks.webhookUrlProblem(url), url).toMatch(/private or loopback/);
    }
    expect(await webhooks.webhookUrlProblem("http://8.8.8.8/hook")).toBeNull();
    expect(await webhooks.webhookUrlProblem("ftp://example.com/x")).toMatch(/http/);
    expect(await webhooks.webhookUrlProblem("not a url")).toMatch(/valid/);

    process.env.WEBHOOK_ALLOW_PRIVATE = "1";
    expect(await webhooks.webhookUrlProblem("http://10.1.2.3/hook")).toBeNull();
    setNodeEnv("development");
    delete process.env.WEBHOOK_ALLOW_PRIVATE;
    expect(await webhooks.webhookUrlProblem("http://127.0.0.1:3000/api/dev/echo")).toBeNull();
  });

  it("a delivery to a private address is recorded as failed, never attempted", async () => {
    setNodeEnv("production");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await prisma.webhookSubscription.create({
      data: { name: "old", url: "http://127.0.0.1:9/hook", secret: "s", events: '["*"]' },
    });
    const [delivery] = await webhooks.emitWebhookEvent("incident.declared", { incident: "INC-1" });
    expect(delivery).toMatchObject({ status: "failed", error: "url resolves to a private or loopback address" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("the status page is public unless STATUS_PAGE_PRIVATE=1", () => {
    expect(config.statusPagePrivate()).toBe(false);
    process.env.STATUS_PAGE_PRIVATE = "1";
    expect(config.statusPagePrivate()).toBe(true);
    delete process.env.STATUS_PAGE_PRIVATE;
  });

  it("normalises APP_URL", () => {
    expect(config.appUrl()).toBeNull();
    process.env.APP_URL = " https://incidents.example.com// ";
    expect(config.appUrl()).toBe("https://incidents.example.com");
  });
});

// ─── Readiness ──────────────────────────────────────────────────────────────

describe("readiness checks", () => {
  const byId = async () => new Map((await ops.readinessChecks()).map((c: any) => [c.id, c]));

  it("an empty, unconfigured instance is clearly not ready", async () => {
    const checks: any = await byId();
    for (const id of ["app_url", "sms_voice", "email", "policy_targets"]) {
      expect(checks.get(id).status, id).toBe("fail");
    }
    expect(checks.get("default_policy").status).toBe("warn");
    expect(checks.get("sms_voice").detail).toMatch(/Nobody's phone will ring/);
  });

  it("flags services with no policy, empty levels, uncovered schedules and missing phones", async () => {
    const nophone = await prisma.user.create({ data: { name: "No Phone", email: "np@test.dev" } });
    await prisma.schedule.create({ data: { name: "Empty Rotation" } });
    const policy = await prisma.escalationPolicy.create({ data: { name: "Hollow" } });
    await prisma.escalationLevel.create({ data: { policyId: policy.id, levelNumber: 1 } });
    await prisma.service.create({ data: { name: "Orphan", slug: "orphan" } });

    const checks: any = await byId();
    expect(checks.get("service_policies")).toMatchObject({ status: "fail" });
    expect(checks.get("service_policies").detail).toContain("Orphan");
    expect(checks.get("policy_targets").detail).toContain("Hollow level 1 has no targets");
    expect(checks.get("schedule_coverage").detail).toContain("Empty Rotation");
    expect(checks.get("phones").detail).toContain(nophone.name);
  });

  it("goes green when everything is wired", async () => {
    process.env.APP_URL = BASE;
    process.env.TWILIO_ACCOUNT_SID = "AC1";
    process.env.TWILIO_AUTH_TOKEN = "t";
    process.env.TWILIO_FROM_NUMBER = "+15559990000";
    process.env.SMTP_URL = "smtps://u:p@smtp.example.com";
    process.env.SLACK_BOT_TOKEN = "xoxb";
    process.env.GOOGLE_CLIENT_ID = "id";
    process.env.GOOGLE_CLIENT_SECRET = "secret";
    process.env.SSO_ALLOWED_DOMAIN = "aiwyn.ai";
    await jira.saveJiraConfig({ baseUrl: "https://x.atlassian.net", email: "a@b.c", apiToken: "t", mockMode: false });

    const user = await prisma.user.create({ data: { name: "On Call", email: "oc@test.dev", phone: "+15550002222" } });
    const schedule = await prisma.schedule.create({
      data: { name: "Primary", members: { create: [{ userId: user.id, position: 0 }] } },
    });
    const policy = await prisma.escalationPolicy.create({ data: { name: "Standard" } });
    const level = await prisma.escalationLevel.create({ data: { policyId: policy.id, levelNumber: 1 } });
    await prisma.escalationTarget.create({ data: { levelId: level.id, scheduleId: schedule.id } });
    await prisma.service.create({ data: { name: "API", slug: "api", escalationPolicyId: policy.id } });
    await esc.setDefaultPolicyId(policy.id);

    const checks = await ops.readinessChecks();
    expect(checks.filter((c: any) => c.status !== "ok").map((c: any) => `${c.id}: ${c.detail}`)).toEqual([]);
  });
});
