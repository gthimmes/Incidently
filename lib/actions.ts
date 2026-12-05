// Core incident operations shared by the UI routes, the public API, alert
// ingestion and the phone/email acknowledge paths.
//
// `actor` is the signed-in user performing the action, or null when the
// system acts on its own (alert promotion, API keys, SMS replies).

import { prisma } from "./db";
import { fireLevel } from "./escalation";
import { broadcastToSlack, openIncidentChannel } from "./slack";
import { instantiateChecklist } from "./checklists";
import { emitWebhookEvent, incidentSnapshot } from "./webhooks";
import { INCIDENT_STATUSES, SEVERITIES, isHighSeverity } from "./constants";

export type Actor = { id: string; name: string };

export const SEVERITY_KEYS = Object.keys(SEVERITIES) as (keyof typeof SEVERITIES)[];
export const STATUS_KEYS = Object.keys(INCIDENT_STATUSES) as (keyof typeof INCIDENT_STATUSES)[];
export const VISIBILITIES = ["public", "internal"] as const;

const sevLabel = (s: string) => SEVERITIES[s as keyof typeof SEVERITIES]?.label ?? s;
const statusLabel = (s: string) => INCIDENT_STATUSES[s as keyof typeof INCIDENT_STATUSES]?.label ?? s;

/**
 * Recompute a service's status from its open incidents: any open SEV0/SEV1
 * means major outage, an open SEV2 means degraded, otherwise operational.
 */
export async function syncServiceStatus(serviceId: string | null | undefined): Promise<void> {
  if (!serviceId) return;
  const open = await prisma.incident.findMany({
    where: { serviceId, status: { not: "resolved" } },
    select: { severity: true },
  });
  const status = open.some((i) => i.severity === "sev0" || i.severity === "sev1")
    ? "major_outage"
    : open.some((i) => i.severity === "sev2")
      ? "degraded"
      : "operational";
  await prisma.service.update({ where: { id: serviceId }, data: { status } }).catch(() => undefined);
}

/** Creates the incident row with the next INC number; safe under concurrent declares. */
async function createNumberedIncident(data: {
  title: string;
  summary?: string | null;
  severity: string;
  serviceId: string | null;
  visibility: string;
}) {
  for (let attempt = 0; ; attempt++) {
    const [counter, max] = await Promise.all([
      prisma.setting.findUnique({ where: { key: "incident_counter" } }),
      prisma.incident.aggregate({ _max: { number: true } }),
    ]);
    const number = Math.max(counter ? parseInt(counter.value, 10) || 0 : 0, max._max.number ?? 0, 1000) + 1;
    try {
      const incident = await prisma.incident.create({ data: { ...data, number } });
      await prisma.setting.upsert({
        where: { key: "incident_counter" },
        create: { key: "incident_counter", value: String(number) },
        update: { value: String(number) },
      });
      return incident;
    } catch (e) {
      // another declare took this number between our read and write — try the next one
      if ((e as { code?: string }).code === "P2002" && attempt < 10) continue;
      throw e;
    }
  }
}

export async function declareIncident(opts: {
  title: string;
  summary?: string;
  severity: string;
  serviceId?: string | null;
  visibility?: string;
  actor?: Actor | null;
  /** Who/what declared it when there is no signed-in user, e.g. "datadog alert" or "API key ci-bot". */
  source?: string;
}) {
  const actor = opts.actor ?? null;
  const declaredBy = actor?.name ?? opts.source ?? "the system";

  let incident = await createNumberedIncident({
    title: opts.title,
    summary: opts.summary ?? null,
    severity: opts.severity,
    serviceId: opts.serviceId || null,
    visibility: opts.visibility === "internal" ? "internal" : "public",
  });
  const { number } = incident;

  await prisma.incidentEvent.create({
    data: {
      incidentId: incident.id,
      kind: "declared",
      message: `Incident declared (${sevLabel(opts.severity)}) by ${declaredBy}`,
      userId: actor?.id,
    },
  });
  if (actor) {
    // the person who declares runs the response until they hand it over
    await prisma.incidentRole.create({ data: { incidentId: incident.id, role: "commander", userId: actor.id } });
    await prisma.incidentEvent.create({
      data: {
        incidentId: incident.id,
        kind: "role_assigned",
        message: `${actor.name} assumed Incident Commander`,
        userId: actor.id,
      },
    });
  }

  await syncServiceStatus(incident.serviceId);
  await instantiateChecklist(incident.id, opts.severity);

  // page level 1 of the escalation policy
  await fireLevel(incident.id, 1);

  const service = incident.serviceId
    ? await prisma.service.findUnique({ where: { id: incident.serviceId } })
    : null;

  // dedicated Slack channel (bot mode only): invite the declarer and everyone just paged
  const paged = await prisma.page.findMany({ where: { incidentId: incident.id }, include: { user: true } });
  const actorEmail = actor
    ? (await prisma.user.findUnique({ where: { id: actor.id }, select: { email: true } }))?.email
    : null;
  const channel = await openIncidentChannel({
    number,
    title: opts.title,
    inviteEmails: [...paged.map((p) => p.user.email), ...(actorEmail ? [actorEmail] : [])],
  });
  if (channel) {
    incident = await prisma.incident.update({
      where: { id: incident.id },
      data: { slackChannel: channel.name, slackChannelId: channel.id },
    });
  }

  await broadcastToSlack({
    incidentId: incident.id,
    text: `:rotating_light: *${sevLabel(opts.severity)} declared* — INC-${number}: ${opts.title}${service ? ` (${service.name})` : ""}${channel ? `. Channel: ${channel.name}` : ""}`,
  });

  await emitWebhookEvent("incident.declared", incidentSnapshot(incident, service?.name));

  return incident;
}

export async function changeIncidentStatus(incidentId: string, status: string, actor: Actor | null = null) {
  if (!(status in INCIDENT_STATUSES)) throw new Error(`unknown status: ${status}`);
  const incident = await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } });
  if (incident.status === status) return incident;

  const reopening = incident.status === "resolved";
  const patch: Record<string, unknown> = { status };
  if (reopening) {
    patch.resolvedAt = null;
    if (status !== "monitoring") patch.mitigatedAt = null;
  }
  if (status === "monitoring" && (reopening || !incident.mitigatedAt)) patch.mitigatedAt = new Date();
  if (status === "resolved") {
    patch.resolvedAt = new Date();
    if (!incident.mitigatedAt) patch.mitigatedAt = new Date();
  }

  const updated = await prisma.incident.update({ where: { id: incidentId }, data: patch });

  const from = statusLabel(incident.status);
  const to = statusLabel(status);
  await prisma.incidentEvent.create({
    data: {
      incidentId,
      kind: status === "resolved" ? "resolved" : "status_change",
      message:
        status === "resolved"
          ? "Incident resolved"
          : reopening
            ? `Incident reopened: ${from} → ${to}`
            : `Status changed: ${from} → ${to}`,
      userId: actor?.id,
    },
  });

  await broadcastToSlack({
    incidentId,
    text:
      status === "resolved"
        ? `:white_check_mark: *INC-${incident.number} resolved* — ${incident.title}`
        : reopening
          ? `:warning: *INC-${incident.number} reopened* — ${incident.title}`
          : `:arrows_counterclockwise: INC-${incident.number} status: ${from} → *${to}*`,
  });

  await syncServiceStatus(incident.serviceId);
  const svc = incident.serviceId
    ? await prisma.service.findUnique({ where: { id: incident.serviceId } })
    : null;
  await emitWebhookEvent(status === "resolved" ? "incident.resolved" : "incident.status_changed", {
    ...incidentSnapshot(updated, svc?.name),
    previous_status: incident.status,
  });

  if (status === "resolved") {
    // settle open pages and scaffold a postmortem for high severities
    await prisma.page.updateMany({ where: { incidentId, status: "pending" }, data: { status: "resolved" } });
    if (isHighSeverity(incident.severity)) {
      const existing = await prisma.postmortem.findUnique({ where: { incidentId } });
      if (!existing) {
        await prisma.postmortem.create({
          data: { incidentId, status: "draft", summary: incident.summary ?? incident.title },
        });
        await prisma.incidentEvent.create({
          data: { incidentId, kind: "note", message: "Postmortem draft created automatically (required for SEV0–SEV2)" },
        });
      }
    }
  }

  return updated;
}

export async function changeIncidentSeverity(incidentId: string, severity: string, actor: Actor | null = null) {
  if (!(severity in SEVERITIES)) throw new Error(`unknown severity: ${severity}`);
  const before = await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } });
  if (before.severity === severity) return before;
  const incident = await prisma.incident.update({ where: { id: incidentId }, data: { severity } });
  await prisma.incidentEvent.create({
    data: {
      incidentId,
      kind: "severity_change",
      message: `Severity changed: ${sevLabel(before.severity)} → ${sevLabel(severity)}`,
      userId: actor?.id,
    },
  });
  await syncServiceStatus(incident.serviceId);
  await broadcastToSlack({
    incidentId,
    text: `:warning: INC-${incident.number} severity: ${sevLabel(before.severity)} → *${sevLabel(severity)}*`,
  });
  const svc = incident.serviceId
    ? await prisma.service.findUnique({ where: { id: incident.serviceId } })
    : null;
  await emitWebhookEvent("incident.severity_changed", {
    ...incidentSnapshot(incident, svc?.name),
    previous_severity: before.severity,
  });
  return incident;
}

/** Edit title, summary, visibility or affected service. */
export async function updateIncidentDetails(
  incidentId: string,
  patch: { title?: string; summary?: string | null; visibility?: string; serviceId?: string | null },
  actor: Actor | null = null,
) {
  const before = await prisma.incident.findUniqueOrThrow({ where: { id: incidentId } });
  const data: Record<string, unknown> = {};
  const changes: string[] = [];
  if (patch.title !== undefined && patch.title !== before.title) {
    data.title = patch.title;
    changes.push(`title changed to "${patch.title}"`);
  }
  if (patch.summary !== undefined && (patch.summary ?? null) !== before.summary) {
    data.summary = patch.summary;
    changes.push("summary updated");
  }
  if (patch.visibility !== undefined && patch.visibility !== before.visibility) {
    data.visibility = patch.visibility;
    changes.push(
      patch.visibility === "internal" ? "made internal (hidden from the status page)" : "made public (shown on the status page)",
    );
  }
  if (patch.serviceId !== undefined && (patch.serviceId ?? null) !== before.serviceId) {
    const svc = patch.serviceId
      ? await prisma.service.findUniqueOrThrow({ where: { id: patch.serviceId } })
      : null;
    data.serviceId = svc?.id ?? null;
    changes.push(svc ? `affected service set to ${svc.name}` : "affected service cleared");
  }
  if (changes.length === 0) return before;

  const incident = await prisma.incident.update({ where: { id: incidentId }, data });
  await prisma.incidentEvent.create({
    data: { incidentId, kind: "note", message: `Incident updated: ${changes.join("; ")}`, userId: actor?.id },
  });
  if ("serviceId" in data) {
    await syncServiceStatus(before.serviceId);
    await syncServiceStatus(incident.serviceId);
  }
  return incident;
}

/**
 * Acknowledge a page. `via` records how (app button, emailed/texted link,
 * SMS reply, voice keypress); `actor` is set when a teammate acknowledges
 * on the paged person's behalf.
 */
export async function acknowledgePage(
  pageId: string,
  opts: { via?: "app" | "link" | "sms" | "voice"; actor?: Actor | null } = {},
) {
  const page = await prisma.page.findUniqueOrThrow({
    where: { id: pageId },
    include: { user: true, incident: true },
  });
  if (page.status !== "pending" && page.status !== "timed_out") return page;
  if (page.incident.status === "resolved") return page;

  const via = opts.via ?? "app";
  const updated = await prisma.page.update({
    where: { id: pageId },
    data: { status: "acknowledged", ackedAt: new Date(), ackedVia: via },
  });
  const onBehalf = opts.actor && opts.actor.id !== page.userId;
  const how = via === "sms" ? " by SMS reply" : via === "voice" ? " by phone" : via === "link" ? " from the page link" : "";
  await prisma.incidentEvent.create({
    data: {
      incidentId: page.incidentId,
      kind: "page_acked",
      message: onBehalf
        ? `${opts.actor!.name} acknowledged the page for ${page.user.name}`
        : `${page.user.name} acknowledged the page${how}`,
      userId: onBehalf ? opts.actor!.id : page.userId,
    },
  });
  if (!page.incident.acknowledgedAt) {
    const incident = await prisma.incident.update({
      where: { id: page.incidentId },
      data: { acknowledgedAt: new Date() },
      include: { service: true },
    });
    await emitWebhookEvent("incident.acknowledged", {
      ...incidentSnapshot(incident, incident.service?.name),
      acknowledged_by: page.user.name,
    });
  }
  return updated;
}

/** Acknowledge every open page a user has (used by SMS replies). Returns the incidents acknowledged. */
export async function acknowledgeAllPagesForUser(userId: string, via: "sms" | "voice") {
  const pages = await prisma.page.findMany({
    where: { userId, status: { in: ["pending", "timed_out"] }, incident: { status: { not: "resolved" } } },
    include: { incident: true },
  });
  for (const page of pages) await acknowledgePage(page.id, { via });
  return [...new Map(pages.map((p) => [p.incidentId, p.incident])).values()];
}
