// Escalation & paging engine.
//
// When an incident is declared we walk the escalation policy of its service
// (or the default policy): level 1 is paged immediately; if nobody
// acknowledges within the level's delay, the next level fires. After the
// last level the policy repeats up to repeatCount times, then gives up
// loudly. One acknowledgement stops automatic escalation for the incident.
//
// Schedule targets resolve to whoever is on call right now: an explicit
// shift (override) if one is active, otherwise the computed rotation.

import crypto from "crypto";
import { prisma } from "./db";
import { pageChannels, pageUser } from "./notify";
import { broadcastToSlack } from "./slack";

const DAY = 24 * 3600_000;

type OnCallUser = { id: string; name: string; avatarColor: string; email: string; phone: string | null; active: boolean };

// ─── Rotation math ──────────────────────────────────────────────────────────

interface RotationShape {
  rotationStart: Date;
  rotationDays: number;
}

function slotIndex(schedule: RotationShape, at: Date): number {
  const slotMs = Math.max(1, schedule.rotationDays) * DAY;
  return Math.floor((at.getTime() - schedule.rotationStart.getTime()) / slotMs);
}

/** Which member of an ordered rotation is on call at a moment. Pure. */
export function rotationMemberAt<T extends { position: number }>(
  schedule: RotationShape,
  members: T[],
  at: Date = new Date(),
): T | null {
  if (members.length === 0) return null;
  const sorted = [...members].sort((a, b) => a.position - b.position);
  const n = sorted.length;
  return sorted[((slotIndex(schedule, at) % n) + n) % n];
}

/** The next `count` rotation slots starting with the one containing `from`. Pure. */
export function rotationSlots<T extends { position: number }>(
  schedule: RotationShape,
  members: T[],
  from: Date = new Date(),
  count = 6,
): { member: T; startsAt: Date; endsAt: Date }[] {
  if (members.length === 0) return [];
  const sorted = [...members].sort((a, b) => a.position - b.position);
  const n = sorted.length;
  const slotMs = Math.max(1, schedule.rotationDays) * DAY;
  const first = slotIndex(schedule, from);
  return Array.from({ length: count }, (_, i) => {
    const idx = first + i;
    const startsAt = new Date(schedule.rotationStart.getTime() + idx * slotMs);
    return { member: sorted[((idx % n) + n) % n], startsAt, endsAt: new Date(startsAt.getTime() + slotMs) };
  });
}

/** Who is on call for a schedule at a given moment? Overrides beat the rotation. */
export async function whoIsOnCall(scheduleId: string, at: Date = new Date()): Promise<OnCallUser | null> {
  const shift = await prisma.shift.findFirst({
    where: { scheduleId, startsAt: { lte: at }, endsAt: { gt: at }, user: { active: true } },
    include: { user: true },
    orderBy: { startsAt: "desc" },
  });
  if (shift) return shift.user;

  const schedule = await prisma.schedule.findUnique({
    where: { id: scheduleId },
    include: { members: { include: { user: true }, orderBy: { position: "asc" } } },
  });
  if (!schedule) return null;
  // a deactivated member's slot is covered by the next active member
  const active = schedule.members.filter((m) => m.user.active);
  const scheduled = rotationMemberAt(schedule, schedule.members, at);
  if (!scheduled) return null;
  if (scheduled.user.active) return scheduled.user;
  const after = active.find((m) => m.position > scheduled.position) ?? active[0];
  return after?.user ?? null;
}

// ─── Policies ───────────────────────────────────────────────────────────────

const DEFAULT_POLICY_KEY = "default_escalation_policy";

export async function getDefaultPolicyId(): Promise<string | null> {
  const row = await prisma.setting.findUnique({ where: { key: DEFAULT_POLICY_KEY } });
  return row?.value || null;
}

export async function setDefaultPolicyId(policyId: string | null): Promise<void> {
  if (!policyId) {
    await prisma.setting.deleteMany({ where: { key: DEFAULT_POLICY_KEY } });
    return;
  }
  await prisma.setting.upsert({
    where: { key: DEFAULT_POLICY_KEY },
    create: { key: DEFAULT_POLICY_KEY, value: policyId },
    update: { value: policyId },
  });
}

/** The policy that pages for an incident: its service's, else the default. */
async function policyForIncident(incident: { service: { escalationPolicyId: string | null } | null }) {
  const id = incident.service?.escalationPolicyId ?? (await getDefaultPolicyId());
  if (!id) return null;
  return prisma.escalationPolicy.findUnique({
    where: { id },
    include: { levels: { orderBy: { levelNumber: "asc" } } },
  });
}

/** Resolve every active user targeted by a given escalation level right now. */
async function resolveLevelUsers(levelId: string) {
  const targets = await prisma.escalationTarget.findMany({ where: { levelId }, include: { user: true } });
  const users = new Map<string, OnCallUser>();
  for (const t of targets) {
    if (t.user) {
      if (t.user.active) users.set(t.user.id, t.user);
    } else if (t.scheduleId) {
      const onCall = await whoIsOnCall(t.scheduleId);
      if (onCall) users.set(onCall.id, onCall);
    }
  }
  return [...users.values()];
}

export function newAckToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

/** Create a page for one user and notify them on every channel they have. */
export async function pageOne(opts: {
  incident: { id: string; number: number; title: string; severity: string };
  user: { id: string };
  level: number;
  cycle: number;
}) {
  const ackToken = newAckToken();
  const page = await prisma.page.create({
    data: {
      incidentId: opts.incident.id,
      userId: opts.user.id,
      level: opts.level,
      cycle: opts.cycle,
      ackToken,
    },
  });
  await pageUser({
    userId: opts.user.id,
    incidentId: opts.incident.id,
    pageId: page.id,
    severity: opts.incident.severity,
    incidentNumber: opts.incident.number,
    title: opts.incident.title,
    ackToken,
  });
  return page;
}

const CHANNEL_LABELS: Record<string, string> = { sms: "SMS", voice: "voice", email: "email" };

/** Fire a specific level of the policy for an incident: create pages + notify. */
export async function fireLevel(
  incidentId: string,
  levelNumber: number,
  cycle = 1,
): Promise<{ paged: string[]; level: number; reason?: "no_policy" | "no_level" | "nobody_on_call" }> {
  const incident = await prisma.incident.findUniqueOrThrow({
    where: { id: incidentId },
    include: { service: true },
  });
  const policy = await policyForIncident(incident);
  if (!policy) {
    if (levelNumber === 1 && cycle === 1) {
      await prisma.incidentEvent.create({
        data: {
          incidentId,
          kind: "escalated",
          message: incident.service
            ? `${incident.service.name} has no escalation policy and no default policy is set — nobody was paged. Page someone manually.`
            : "No service selected and no default escalation policy is set — nobody was paged. Page someone manually.",
        },
      });
    }
    return { paged: [], level: levelNumber, reason: "no_policy" };
  }

  const level = policy.levels.find((l) => l.levelNumber === levelNumber);
  if (!level) return { paged: [], level: levelNumber, reason: "no_level" };

  // people who already acknowledged are on it; don't page them again
  const acked = await prisma.page.findMany({
    where: { incidentId, status: "acknowledged" },
    select: { userId: true },
  });
  const ackedIds = new Set(acked.map((p) => p.userId));
  const users = (await resolveLevelUsers(level.id)).filter((u) => !ackedIds.has(u.id));

  if (users.length === 0) {
    const next = policy.levels.find((l) => l.levelNumber === levelNumber + 1);
    await prisma.incidentEvent.create({
      data: {
        incidentId,
        kind: "escalated",
        message: `Escalation level ${levelNumber} of "${policy.name}" has nobody to page${next ? ` — skipping to level ${next.levelNumber}` : ""}`,
      },
    });
    if (next) return fireLevel(incidentId, next.levelNumber, cycle);
    return { paged: [], level: levelNumber, reason: "nobody_on_call" };
  }

  const channels = new Set<string>();
  for (const user of users) {
    await pageOne({ incident, user, level: levelNumber, cycle });
    for (const c of pageChannels(user, incident.severity)) channels.add(CHANNEL_LABELS[c] ?? c);
  }
  const names = users.map((u) => u.name);
  await prisma.incidentEvent.create({
    data: {
      incidentId,
      kind: "page_sent",
      message: `Paged level ${levelNumber}: ${names.join(", ")} (${[...channels].join(" · ")})`,
    },
  });
  return { paged: names, level: levelNumber };
}

/** Page one specific person outside the policy ("get me the database expert"). */
export async function pageUserManually(incidentId: string, userId: string, actor: { id: string; name: string }) {
  const incident = await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!user.active) throw new Error("user is deactivated");
  const latest = await prisma.page.findFirst({
    where: { incidentId },
    orderBy: [{ cycle: "desc" }, { level: "desc" }],
  });
  // level 0 = outside the policy; never auto-escalates
  const page = await pageOne({ incident, user, level: 0, cycle: latest?.cycle ?? 1 });
  await prisma.incidentEvent.create({
    data: { incidentId, kind: "page_sent", message: `${actor.name} paged ${user.name} directly`, userId: actor.id },
  });
  return page;
}

/**
 * Escalation sweep, run every minute by the background ticker: for each
 * open, unacknowledged incident whose current level has waited longer than
 * its delay, time those pages out and fire the next level (or the next pass
 * of the policy, or give up loudly).
 */
export async function sweepEscalations(now: Date = new Date()) {
  const pending = await prisma.page.findMany({
    where: {
      status: "pending",
      level: { gt: 0 },
      incident: { status: { not: "resolved" }, acknowledgedAt: null },
    },
    include: { incident: { include: { service: true } } },
    orderBy: { sentAt: "asc" },
  });

  const byIncident = new Map<string, typeof pending>();
  for (const page of pending) {
    const list = byIncident.get(page.incidentId) ?? [];
    list.push(page);
    byIncident.set(page.incidentId, list);
  }

  let escalated = 0;
  for (const [incidentId, pages] of byIncident) {
    // one incident's failure must not stop the others from escalating
    try {
      const incident = pages[0].incident;
      const policy = await policyForIncident(incident);
      if (!policy) continue;

      const current = pages.reduce((a, b) => (b.cycle > a.cycle || (b.cycle === a.cycle && b.level > a.level) ? b : a));
      const level = policy.levels.find((l) => l.levelNumber === current.level);
      if (!level) continue;

      const group = pages.filter((p) => p.cycle === current.cycle && p.level === current.level);
      const deadline = new Date(group[0].sentAt.getTime() + level.delayMinutes * 60_000);
      if (now < deadline) continue;

      await prisma.page.updateMany({
        where: { id: { in: pages.map((p) => p.id) }, status: "pending" },
        data: { status: "timed_out" },
      });

      const nextLevel = policy.levels.find((l) => l.levelNumber === current.level + 1);
      if (nextLevel) {
        await prisma.incidentEvent.create({
          data: {
            incidentId,
            kind: "escalated",
            message: `Page to level ${current.level} not acknowledged within ${level.delayMinutes}m — escalating to level ${nextLevel.levelNumber}`,
          },
        });
        await fireLevel(incidentId, nextLevel.levelNumber, current.cycle);
      } else if (current.cycle < policy.repeatCount) {
        await prisma.incidentEvent.create({
          data: {
            incidentId,
            kind: "escalated",
            message: `Nobody acknowledged through level ${current.level} — restarting "${policy.name}" (pass ${current.cycle + 1} of ${policy.repeatCount})`,
          },
        });
        await fireLevel(incidentId, 1, current.cycle + 1);
      } else {
        await prisma.incidentEvent.create({
          data: {
            incidentId,
            kind: "escalated",
            message: `Escalation policy "${policy.name}" exhausted — nobody acknowledged. Page someone manually.`,
          },
        });
        await broadcastToSlack({
          incidentId,
          text: `:sos: *INC-${incident.number} is unacknowledged* — the escalation policy ran out without anyone acknowledging: ${incident.title}`,
        });
      }
      escalated += 1;
    } catch (err) {
      console.error(`[incidently] escalation failed for incident ${incidentId}:`, err);
    }
  }
  return { escalated };
}
