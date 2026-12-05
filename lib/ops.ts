// Operational readiness: what is and is not hooked up on this deployment.
// Feeds the Settings "System readiness" panel and the startup log.

import { prisma } from "./db";
import { pruneExpiredSessions } from "./auth-core";
import { appUrl, isProduction } from "./config";
import { getDefaultPolicyId, whoIsOnCall } from "./escalation";
import { smtpConfigured, twilioConfigured } from "./notify";
import { slackMode } from "./slack";
import { googleSsoConfigured } from "./sso";
import { getJiraConfig } from "./jira";

export interface ReadinessCheck {
  id: string;
  label: string;
  status: "ok" | "warn" | "fail";
  detail: string;
}

const RETENTION_DAYS = Number(process.env.RETENTION_DAYS ?? 180);

/** Deletes expired sessions and old delivery logs. Incident history is never pruned. */
export async function housekeeping(): Promise<void> {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 3600_000);
  await pruneExpiredSessions();
  await prisma.webhookDelivery.deleteMany({ where: { createdAt: { lt: cutoff } } });
  // keep notifications tied to incidents (they are part of the record); prune the rest
  await prisma.notification.deleteMany({ where: { createdAt: { lt: cutoff }, incidentId: null } });
  await prisma.alert.deleteMany({ where: { status: "resolved", resolvedAt: { lt: cutoff }, incidentId: null } });
}

export async function readinessChecks(): Promise<ReadinessCheck[]> {
  const checks: ReadinessCheck[] = [];
  const add = (id: string, label: string, status: ReadinessCheck["status"], detail: string) =>
    checks.push({ id, label, status, detail });

  const base = appUrl();
  add(
    "app_url",
    "Public URL (APP_URL)",
    base ? (base.startsWith("https://") || !isProduction() ? "ok" : "warn") : "fail",
    base
      ? base.startsWith("https://")
        ? base
        : `${base} — not https, so session cookies are not marked Secure`
      : "Not set. Pages cannot include an acknowledge link, phone acknowledgement is off, and invite emails have no link.",
  );

  add(
    "sms_voice",
    "SMS and voice paging (Twilio)",
    twilioConfigured() ? "ok" : "fail",
    twilioConfigured()
      ? `Live, sending from ${process.env.TWILIO_FROM_NUMBER}`
      : "Not configured — SMS and voice pages are only simulated. Nobody's phone will ring.",
  );

  add(
    "email",
    "Email (SMTP)",
    smtpConfigured() ? "ok" : "fail",
    smtpConfigured()
      ? `Live, sending as ${process.env.EMAIL_FROM ?? "(EMAIL_FROM not set)"}`
      : "Not configured — page emails, invites and password resets are only simulated.",
  );

  const slack = slackMode();
  add(
    "slack",
    "Slack",
    slack === "simulator" ? "warn" : "ok",
    slack === "bot"
      ? "Live with a bot token: broadcasts plus a dedicated channel per incident"
      : slack === "webhook"
        ? "Live via incoming webhook: broadcasts only (no per-incident channels)"
        : "Not configured — Slack messages are only simulated.",
  );

  add(
    "sso",
    "Google sign-in",
    googleSsoConfigured() ? "ok" : "warn",
    googleSsoConfigured()
      ? `Enabled${process.env.SSO_ALLOWED_DOMAIN ? ` for @${process.env.SSO_ALLOWED_DOMAIN}` : " — SSO_ALLOWED_DOMAIN is not set, so any Google account can sign in"}`
      : "Not configured — people sign in with passwords.",
  );

  const jira = await getJiraConfig();
  add(
    "jira",
    "Jira",
    jira.mockMode || !jira.baseUrl ? "warn" : "ok",
    jira.mockMode || !jira.baseUrl ? "Mock mode — pushed action items do not create real Jira issues." : `Connected to ${jira.baseUrl}`,
  );

  // ── on-call coverage ──
  const [services, schedules, defaultPolicy, policies, noPhone] = await Promise.all([
    prisma.service.findMany({ select: { name: true, escalationPolicyId: true } }),
    prisma.schedule.findMany({ select: { id: true, name: true } }),
    getDefaultPolicyId(),
    prisma.escalationPolicy.findMany({ include: { levels: { include: { targets: true } } } }),
    prisma.user.findMany({ where: { active: true, phone: null, role: { not: "observer" } }, select: { name: true } }),
  ]);

  const uncovered = services.filter((s) => !s.escalationPolicyId);
  add(
    "service_policies",
    "Every service pages someone",
    uncovered.length === 0 ? "ok" : defaultPolicy ? "warn" : "fail",
    uncovered.length === 0
      ? `All ${services.length} services have an escalation policy`
      : `${uncovered.map((s) => s.name).join(", ")} ${uncovered.length === 1 ? "has" : "have"} no escalation policy${defaultPolicy ? " (the default policy applies)" : " and there is no default policy — incidents there page nobody"}`,
  );

  add(
    "default_policy",
    "Default escalation policy",
    defaultPolicy ? "ok" : "warn",
    defaultPolicy
      ? policies.find((p) => p.id === defaultPolicy)?.name ?? "Set, but the policy no longer exists"
      : "Not set — incidents declared without a service page nobody.",
  );

  const emptyLevels = policies.flatMap((p) =>
    p.levels.filter((l) => l.targets.length === 0).map((l) => `${p.name} level ${l.levelNumber}`),
  );
  const noLevels = policies.filter((p) => p.levels.length === 0).map((p) => p.name);
  add(
    "policy_targets",
    "Escalation levels have targets",
    emptyLevels.length || noLevels.length ? "fail" : policies.length ? "ok" : "fail",
    policies.length === 0
      ? "There are no escalation policies yet."
      : emptyLevels.length || noLevels.length
        ? [...noLevels.map((n) => `${n} has no levels`), ...emptyLevels.map((l) => `${l} has no targets`)].join("; ")
        : `${policies.length} ${policies.length === 1 ? "policy" : "policies"}, every level has someone to page`,
  );

  const nobody: string[] = [];
  for (const s of schedules) if (!(await whoIsOnCall(s.id))) nobody.push(s.name);
  add(
    "schedule_coverage",
    "Someone is on call for every schedule",
    nobody.length ? "fail" : schedules.length ? "ok" : "warn",
    schedules.length === 0
      ? "There are no on-call schedules yet."
      : nobody.length
        ? `Nobody is on call right now for: ${nobody.join(", ")}`
        : `${schedules.length} ${schedules.length === 1 ? "schedule" : "schedules"} covered right now`,
  );

  add(
    "phones",
    "Responders have phone numbers",
    noPhone.length ? "warn" : "ok",
    noPhone.length
      ? `${noPhone.map((u) => u.name).join(", ")} ${noPhone.length === 1 ? "has" : "have"} no phone number and can only be paged by email`
      : "Every admin and responder has a phone number",
  );

  return checks;
}

/** Problems worth shouting about in the server log when running in production. */
export async function startupWarnings(): Promise<string[]> {
  if (!isProduction()) return [];
  try {
    return (await readinessChecks()).filter((c) => c.status === "fail").map((c) => `${c.label}: ${c.detail}`);
  } catch (e) {
    return [`could not run readiness checks: ${e instanceof Error ? e.message : String(e)}`];
  }
}
