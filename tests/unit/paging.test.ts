/**
 * Paging and incident-handling unit tests for the production behaviours:
 * computed rotations, overrides, deactivated users, policy repeats and
 * exhaustion, the default policy, acknowledgement paths, reopening,
 * severity changes, incident numbering, Twilio signatures and webhook retries.
 */
import { beforeAll, afterAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import crypto from "crypto";
import { initTestDb, cleanupTestDb, wipeAll } from "./test-db";

/* eslint-disable @typescript-eslint/no-explicit-any */
let prisma: any;
let esc: any, actions: any, notify: any, webhooks: any;
let dbFile: string;

const MIN = 60_000;
const DAY = 24 * 3600_000;

beforeAll(async () => {
  dbFile = initTestDb("paging");
  ({ prisma } = await import("@/lib/db"));
  esc = await import("@/lib/escalation");
  actions = await import("@/lib/actions");
  notify = await import("@/lib/notify");
  webhooks = await import("@/lib/webhooks");
});

afterAll(async () => {
  await prisma.$disconnect();
  cleanupTestDb(dbFile);
});

beforeEach(async () => {
  delete process.env.APP_URL;
  await wipeAll(prisma);
});

afterEach(() => {
  delete process.env.APP_URL;
  vi.unstubAllGlobals();
});

let seq = 0;
function user(name: string, extra: Record<string, unknown> = {}) {
  seq += 1;
  return prisma.user.create({
    data: { name, email: `${name.toLowerCase().replace(/\s+/g, ".")}${seq}@test.dev`, phone: `+1555000${1000 + seq}`, ...extra },
  });
}

/** Two-level policy: level 1 = alice (5 min), level 2 = bob (10 min). */
async function world(opts: { repeatCount?: number } = {}) {
  const alice = await user("Alice");
  const bob = await user("Bob");
  const policy = await prisma.escalationPolicy.create({
    data: { name: "Standard", repeatCount: opts.repeatCount ?? 1 },
  });
  const l1 = await prisma.escalationLevel.create({ data: { policyId: policy.id, levelNumber: 1, delayMinutes: 5 } });
  const l2 = await prisma.escalationLevel.create({ data: { policyId: policy.id, levelNumber: 2, delayMinutes: 10 } });
  await prisma.escalationTarget.create({ data: { levelId: l1.id, userId: alice.id } });
  await prisma.escalationTarget.create({ data: { levelId: l2.id, userId: bob.id } });
  const service = await prisma.service.create({
    data: { name: "Core API", slug: "core-api", tier: 1, escalationPolicyId: policy.id },
  });
  return { alice, bob, policy, service, l1, l2 };
}

const backdate = (incidentId: string, minutes: number) =>
  prisma.page.updateMany({
    where: { incidentId, status: "pending" },
    data: { sentAt: new Date(Date.now() - minutes * MIN) },
  });

async function events(incidentId: string): Promise<string[]> {
  const rows = await prisma.incidentEvent.findMany({ where: { incidentId }, orderBy: { createdAt: "asc" } });
  return rows.map((e: any) => e.message as string);
}

describe("rotation math", () => {
  const schedule = { rotationStart: new Date("2026-01-05T00:00:00Z"), rotationDays: 7 };
  const members = [{ position: 1, name: "b" }, { position: 0, name: "a" }, { position: 2, name: "c" }];

  it("walks members in position order, one slot each, forever", () => {
    const at = (days: number) => new Date(schedule.rotationStart.getTime() + days * DAY);
    expect(esc.rotationMemberAt(schedule, members, at(0)).name).toBe("a");
    expect(esc.rotationMemberAt(schedule, members, at(6.9)).name).toBe("a");
    expect(esc.rotationMemberAt(schedule, members, at(7)).name).toBe("b");
    expect(esc.rotationMemberAt(schedule, members, at(14)).name).toBe("c");
    expect(esc.rotationMemberAt(schedule, members, at(21)).name).toBe("a");
    expect(esc.rotationMemberAt(schedule, members, at(7 * 3000 + 1)).name).toBe("a"); // decades later
  });

  it("is defined before the rotation start and empty with no members", () => {
    const before = new Date(schedule.rotationStart.getTime() - DAY);
    expect(esc.rotationMemberAt(schedule, members, before).name).toBe("c");
    expect(esc.rotationMemberAt(schedule, [], new Date())).toBeNull();
  });

  it("lists upcoming slots with contiguous boundaries", () => {
    const slots = esc.rotationSlots(schedule, members, new Date(schedule.rotationStart.getTime() + DAY), 4);
    expect(slots.map((s: any) => s.member.name)).toEqual(["a", "b", "c", "a"]);
    expect(slots[0].startsAt.toISOString()).toBe("2026-01-05T00:00:00.000Z");
    for (let i = 1; i < slots.length; i++) {
      expect(slots[i].startsAt.getTime()).toBe(slots[i - 1].endsAt.getTime());
    }
  });
});

describe("who is on call", () => {
  async function scheduleWith(names: string[]) {
    const people = [];
    for (const n of names) people.push(await user(n));
    const schedule = await prisma.schedule.create({
      data: {
        name: "Primary",
        rotationDays: 7,
        rotationStart: new Date(Date.now() - DAY),
        members: { create: people.map((p: any, i: number) => ({ userId: p.id, position: i })) },
      },
    });
    return { schedule, people };
  }

  it("uses the computed rotation with no shift rows at all", async () => {
    const { schedule, people } = await scheduleWith(["Ann", "Ben"]);
    expect((await esc.whoIsOnCall(schedule.id)).id).toBe(people[0].id);
    const nextWeek = new Date(Date.now() + 7 * DAY);
    expect((await esc.whoIsOnCall(schedule.id, nextWeek)).id).toBe(people[1].id);
    // coverage never runs out
    expect(await esc.whoIsOnCall(schedule.id, new Date(Date.now() + 3650 * DAY))).not.toBeNull();
  });

  it("an override beats the rotation and the rotation resumes afterwards", async () => {
    const { schedule, people } = await scheduleWith(["Ann", "Ben"]);
    await prisma.shift.create({
      data: { scheduleId: schedule.id, userId: people[1].id, startsAt: new Date(Date.now() - MIN), endsAt: new Date(Date.now() + 60 * MIN) },
    });
    expect((await esc.whoIsOnCall(schedule.id)).id).toBe(people[1].id);
    expect((await esc.whoIsOnCall(schedule.id, new Date(Date.now() + 120 * MIN))).id).toBe(people[0].id);
  });

  it("skips a deactivated member and ignores a deactivated user's override", async () => {
    const { schedule, people } = await scheduleWith(["Ann", "Ben"]);
    await prisma.user.update({ where: { id: people[0].id }, data: { active: false } });
    expect((await esc.whoIsOnCall(schedule.id)).id).toBe(people[1].id);

    const gone = await user("Gone", { active: false });
    await prisma.shift.create({
      data: { scheduleId: schedule.id, userId: gone.id, startsAt: new Date(Date.now() - MIN), endsAt: new Date(Date.now() + 60 * MIN) },
    });
    expect((await esc.whoIsOnCall(schedule.id)).id).toBe(people[1].id);
  });

  it("returns nobody for an empty schedule", async () => {
    const schedule = await prisma.schedule.create({ data: { name: "Empty" } });
    expect(await esc.whoIsOnCall(schedule.id)).toBeNull();
  });
});

describe("escalation policy", () => {
  it("gives every page an acknowledge token and puts the link in the SMS when APP_URL is set", async () => {
    process.env.APP_URL = "https://incidents.example.com/";
    const { service } = await world();
    const incident = await actions.declareIncident({ title: "Down", severity: "sev1", serviceId: service.id });
    const page = await prisma.page.findFirstOrThrow({ where: { incidentId: incident.id }, omit: { ackToken: false } });
    expect(page.ackToken).toBeTruthy();
    // ordinary reads (what the incident room sends to browsers) do not include it
    expect((await prisma.page.findFirstOrThrow({ where: { incidentId: incident.id } })).ackToken).toBeUndefined();
    const sms = await prisma.notification.findFirstOrThrow({ where: { pageId: page.id, channel: "sms" } });
    expect(sms.body).toContain(`https://incidents.example.com/ack/${page.ackToken}`);
    expect(sms.body).toContain("Reply ACK");
  });

  it("times out the last level, then gives up loudly when the policy does not repeat", async () => {
    const { service } = await world();
    const incident = await actions.declareIncident({ title: "Down", severity: "sev1", serviceId: service.id });
    await backdate(incident.id, 6);
    await esc.sweepEscalations(); // level 1 → 2
    await backdate(incident.id, 11);
    const result = await esc.sweepEscalations(); // level 2 has no successor
    expect(result.escalated).toBe(1);

    expect(await prisma.page.count({ where: { status: "pending" } })).toBe(0);
    expect((await events(incident.id)).some((m) => m.includes("exhausted"))).toBe(true);
    // and it does not keep shouting every minute
    expect((await esc.sweepEscalations()).escalated).toBe(0);
  });

  it("restarts from level 1 when repeatCount allows another pass", async () => {
    const { service, alice } = await world({ repeatCount: 2 });
    const incident = await actions.declareIncident({ title: "Down", severity: "sev1", serviceId: service.id });
    await backdate(incident.id, 6);
    await esc.sweepEscalations();
    await backdate(incident.id, 11);
    await esc.sweepEscalations();

    const pending = await prisma.page.findMany({ where: { status: "pending" } });
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ userId: alice.id, level: 1, cycle: 2 });
    expect((await events(incident.id)).some((m) => m.includes("pass 2 of 2"))).toBe(true);

    // second pass runs out → exhausted, no third pass
    await backdate(incident.id, 6);
    await esc.sweepEscalations();
    await backdate(incident.id, 11);
    await esc.sweepEscalations();
    expect(await prisma.page.count({ where: { status: "pending" } })).toBe(0);
    expect(await prisma.page.count({ where: { cycle: 3 } })).toBe(0);
  });

  it("one acknowledgement stops escalation even if a teammate's page is still pending", async () => {
    const { service, l1 } = await world();
    const carol = await user("Carol");
    await prisma.escalationTarget.create({ data: { levelId: l1.id, userId: carol.id } });
    const incident = await actions.declareIncident({ title: "Down", severity: "sev1", serviceId: service.id });
    const pages = await prisma.page.findMany({ where: { incidentId: incident.id } });
    expect(pages).toHaveLength(2);

    await actions.acknowledgePage(pages[0].id);
    await backdate(incident.id, 60);
    expect((await esc.sweepEscalations()).escalated).toBe(0);
    expect(await prisma.page.count({ where: { level: 2 } })).toBe(0);
  });

  it("skips a level with nobody to page instead of stalling", async () => {
    const { service, alice, bob } = await world();
    await prisma.user.update({ where: { id: alice.id }, data: { active: false } });
    const incident = await actions.declareIncident({ title: "Down", severity: "sev1", serviceId: service.id });
    const pages = await prisma.page.findMany({ where: { incidentId: incident.id } });
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({ userId: bob.id, level: 2 });
    expect((await events(incident.id)).some((m) => m.includes("nobody to page"))).toBe(true);
  });

  it("uses the default policy for incidents without a service", async () => {
    const { policy, alice } = await world();
    await esc.setDefaultPolicyId(policy.id);
    const incident = await actions.declareIncident({ title: "Mystery", severity: "sev2" });
    const pages = await prisma.page.findMany({ where: { incidentId: incident.id } });
    expect(pages.map((p: any) => p.userId)).toEqual([alice.id]);
  });

  it("says so on the timeline when nothing covers the incident", async () => {
    await world();
    const incident = await actions.declareIncident({ title: "Mystery", severity: "sev2" });
    expect(await prisma.page.count({ where: { incidentId: incident.id } })).toBe(0);
    expect((await events(incident.id)).some((m) => m.includes("nobody was paged"))).toBe(true);
  });

  it("does not page the same person twice once they have acknowledged", async () => {
    const { service, l2, alice } = await world();
    await prisma.escalationTarget.create({ data: { levelId: l2.id, userId: alice.id } });
    const incident = await actions.declareIncident({ title: "Down", severity: "sev1", serviceId: service.id });
    const first = await prisma.page.findFirstOrThrow({ where: { incidentId: incident.id } });
    await actions.acknowledgePage(first.id);
    const { paged } = await esc.fireLevel(incident.id, 2);
    expect(paged).toEqual(["Bob"]);
  });

  it("pages a specific person on request, outside the policy", async () => {
    const { service, alice } = await world();
    const dana = await user("Dana");
    const incident = await actions.declareIncident({ title: "Down", severity: "sev3", serviceId: service.id });
    const page = await esc.pageUserManually(incident.id, dana.id, alice);
    expect(page).toMatchObject({ userId: dana.id, level: 0, status: "pending" });
    expect((await events(incident.id)).some((m) => m.includes("Alice paged Dana directly"))).toBe(true);
    // direct pages never auto-escalate
    await prisma.page.updateMany({ where: { userId: alice.id }, data: { status: "acknowledged" } });
    await prisma.incident.update({ where: { id: incident.id }, data: { acknowledgedAt: null } });
    await backdate(incident.id, 600);
    expect((await esc.sweepEscalations()).escalated).toBe(0);
  });
});

describe("acknowledging", () => {
  it("records how the page was acknowledged and stamps the incident once", async () => {
    const { service } = await world();
    const incident = await actions.declareIncident({ title: "Down", severity: "sev1", serviceId: service.id });
    const page = await prisma.page.findFirstOrThrow({ where: { incidentId: incident.id } });
    const updated = await actions.acknowledgePage(page.id, { via: "link" });
    expect(updated).toMatchObject({ status: "acknowledged", ackedVia: "link" });
    expect((await events(incident.id)).some((m) => m.includes("from the page link"))).toBe(true);
    expect((await prisma.incident.findUniqueOrThrow({ where: { id: incident.id } })).acknowledgedAt).not.toBeNull();
    // idempotent
    await actions.acknowledgePage(page.id, { via: "sms" });
    expect((await prisma.page.findUniqueOrThrow({ where: { id: page.id } })).ackedVia).toBe("link");
  });

  it("says who acknowledged on someone else's behalf", async () => {
    const { service, bob } = await world();
    const incident = await actions.declareIncident({ title: "Down", severity: "sev1", serviceId: service.id });
    const page = await prisma.page.findFirstOrThrow({ where: { incidentId: incident.id } });
    await actions.acknowledgePage(page.id, { via: "app", actor: bob });
    expect((await events(incident.id)).some((m) => m === "Bob acknowledged the page for Alice")).toBe(true);
  });

  it("a late acknowledgement of a timed-out page still counts", async () => {
    const { service } = await world();
    const incident = await actions.declareIncident({ title: "Down", severity: "sev1", serviceId: service.id });
    await backdate(incident.id, 6);
    await esc.sweepEscalations();
    const timedOut = await prisma.page.findFirstOrThrow({ where: { incidentId: incident.id, status: "timed_out" } });
    expect((await actions.acknowledgePage(timedOut.id, { via: "sms" })).status).toBe("acknowledged");
  });

  it("an SMS reply acknowledges every open page for that person", async () => {
    const { service, alice } = await world();
    const a = await actions.declareIncident({ title: "One", severity: "sev3", serviceId: service.id });
    await actions.changeIncidentStatus(a.id, "resolved");
    const b = await actions.declareIncident({ title: "Two", severity: "sev3", serviceId: service.id });
    const acked = await actions.acknowledgeAllPagesForUser(alice.id, "sms");
    expect(acked.map((i: any) => i.id)).toEqual([b.id]);
    expect(await prisma.page.count({ where: { userId: alice.id, status: "acknowledged" } })).toBe(1);
  });
});

describe("incident lifecycle", () => {
  it("attributes a system-declared incident to its source, with no commander", async () => {
    const { service } = await world();
    const incident = await actions.declareIncident({ title: "Auto", severity: "sev2", serviceId: service.id, source: "datadog alert" });
    expect(await prisma.incidentRole.count({ where: { incidentId: incident.id } })).toBe(0);
    expect((await events(incident.id))[0]).toBe("Incident declared (SEV2) by datadog alert");
  });

  it("numbers concurrent declarations uniquely", async () => {
    const { service } = await world();
    const made = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        actions.declareIncident({ title: `Burst ${i}`, severity: "sev4", serviceId: service.id }),
      ),
    );
    expect(new Set(made.map((m: any) => m.number)).size).toBe(6);
  });

  it("reopening clears the resolved time and degrades the service again", async () => {
    const { service, alice } = await world();
    const incident = await actions.declareIncident({ title: "Down", severity: "sev1", serviceId: service.id });
    await actions.changeIncidentStatus(incident.id, "resolved", alice);
    expect((await prisma.service.findUniqueOrThrow({ where: { id: service.id } })).status).toBe("operational");

    const reopened = await actions.changeIncidentStatus(incident.id, "investigating", alice);
    expect(reopened.resolvedAt).toBeNull();
    expect((await prisma.service.findUniqueOrThrow({ where: { id: service.id } })).status).toBe("major_outage");
    expect((await events(incident.id)).some((m) => m.startsWith("Incident reopened"))).toBe(true);
    // resolving again does not create a second postmortem
    await actions.changeIncidentStatus(incident.id, "resolved", alice);
    expect(await prisma.postmortem.count({ where: { incidentId: incident.id } })).toBe(1);
  });

  it("changing severity re-computes the service status", async () => {
    const { service } = await world();
    const incident = await actions.declareIncident({ title: "Slow", severity: "sev3", serviceId: service.id });
    const status = async () => (await prisma.service.findUniqueOrThrow({ where: { id: service.id } })).status;
    expect(await status()).toBe("operational");
    await actions.changeIncidentSeverity(incident.id, "sev1");
    expect(await status()).toBe("major_outage");
    await actions.changeIncidentSeverity(incident.id, "sev2");
    expect(await status()).toBe("degraded");
    await actions.changeIncidentSeverity(incident.id, "sev4");
    expect(await status()).toBe("operational");
  });

  it("rejects unknown statuses and severities", async () => {
    const { service } = await world();
    const incident = await actions.declareIncident({ title: "Down", severity: "sev3", serviceId: service.id });
    await expect(actions.changeIncidentStatus(incident.id, "banana")).rejects.toThrow(/unknown status/);
    await expect(actions.changeIncidentSeverity(incident.id, "sev9")).rejects.toThrow(/unknown severity/);
  });

  it("edits details and moves the incident between services", async () => {
    const { service, alice } = await world();
    const other = await prisma.service.create({ data: { name: "Search", slug: "search", tier: 2 } });
    const incident = await actions.declareIncident({ title: "Down", severity: "sev1", serviceId: service.id });
    const updated = await actions.updateIncidentDetails(
      incident.id,
      { title: "Checkout down", visibility: "internal", serviceId: other.id },
      alice,
    );
    expect(updated).toMatchObject({ title: "Checkout down", visibility: "internal", serviceId: other.id });
    expect((await prisma.service.findUniqueOrThrow({ where: { id: service.id } })).status).toBe("operational");
    expect((await prisma.service.findUniqueOrThrow({ where: { id: other.id } })).status).toBe("major_outage");
  });
});

describe("Twilio request signatures", () => {
  const token = "twilio-auth-token";
  const url = "https://incidents.example.com/api/twilio/sms";
  const params = { From: "+15550001111", Body: "ACK", To: "+15559998888" };
  const sign = (u: string, p: Record<string, string>) =>
    crypto
      .createHmac("sha1", token)
      .update(Object.keys(p).sort().reduce((acc, k) => acc + k + p[k], u))
      .digest("base64");

  it("accepts a correctly signed request", () => {
    expect(notify.validTwilioSignature(token, sign(url, params), url, params)).toBe(true);
  });

  it("rejects a missing, wrong, or replayed-to-another-URL signature and tampered bodies", () => {
    expect(notify.validTwilioSignature(token, null, url, params)).toBe(false);
    expect(notify.validTwilioSignature(token, "AAAA", url, params)).toBe(false);
    expect(notify.validTwilioSignature(token, sign(url, params), `${url}?x=1`, params)).toBe(false);
    expect(notify.validTwilioSignature(token, sign(url, params), url, { ...params, From: "+15550002222" })).toBe(false);
  });

  it("builds a call script that asks for a keypress only when it can receive one", () => {
    expect(notify.voiceTwiml("Server down")).not.toContain("<Gather");
    const xml = notify.voiceTwiml("A & B", "https://incidents.example.com/api/twilio/voice/tok?a=1&b=2");
    expect(xml).toContain("<Gather");
    expect(xml).toContain("Press 1 to acknowledge");
    expect(xml).toContain("A &amp; B");
    expect(xml).toContain("a=1&amp;b=2");
  });
});

describe("webhook retries", () => {
  async function sub() {
    return prisma.webhookSubscription.create({
      data: { name: "hook", url: "https://receiver.example.com/hook", secret: "whsec_test", events: '["*"]' },
    });
  }

  it("schedules a retry after a failure and stops after the last attempt", async () => {
    await sub();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 500 })));
    const [first] = await webhooks.emitWebhookEvent("incident.declared", { incident: "INC-1" });
    expect(first.status).toBe("failed");
    expect(first.attempt).toBe(1);
    expect(first.nextRetryAt).not.toBeNull();

    // not due yet
    expect(await webhooks.retryFailedDeliveries(new Date())).toBe(0);

    let rounds = 0;
    for (;;) {
      const n = await webhooks.retryFailedDeliveries(new Date(Date.now() + 24 * 3600_000));
      if (n === 0) break;
      rounds += 1;
    }
    expect(rounds).toBe(3); // attempts 2, 3 and 4
    const all = await prisma.webhookDelivery.findMany({ orderBy: { attempt: "asc" } });
    expect(all.map((d: any) => d.attempt)).toEqual([1, 2, 3, 4]);
    expect(all.every((d: any) => d.nextRetryAt === null)).toBe(true);
  });

  it("a retry that succeeds ends the chain", async () => {
    await sub();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("no", { status: 503 }))
      .mockResolvedValue(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await webhooks.emitWebhookEvent("incident.declared", { incident: "INC-1" });
    expect(await webhooks.retryFailedDeliveries(new Date(Date.now() + 3600_000))).toBe(1);
    expect(await webhooks.retryFailedDeliveries(new Date(Date.now() + 24 * 3600_000))).toBe(0);
    const last = await prisma.webhookDelivery.findFirstOrThrow({ orderBy: { attempt: "desc" } });
    expect(last).toMatchObject({ attempt: 2, status: "success" });
  });

  it("test pings are never retried", async () => {
    const s = await sub();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 500 })));
    const d = await webhooks.sendTestDelivery(s.id);
    expect(d.nextRetryAt).toBeNull();
  });
});
