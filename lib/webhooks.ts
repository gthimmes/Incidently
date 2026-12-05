// Outbound webhooks: external systems subscribe to incident events and
// receive HMAC-SHA256 signed POSTs. Every attempt is logged as a
// WebhookDelivery and can be redelivered.

import crypto from "crypto";
import dns from "dns/promises";
import net from "net";
import { prisma } from "./db";
import { isProduction } from "./config";

export const WEBHOOK_EVENTS = [
  "incident.declared",
  "incident.acknowledged",
  "incident.status_changed",
  "incident.severity_changed",
  "incident.resolved",
  "incident.update_published",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

const DELIVERY_TIMEOUT_MS = 5_000;
// Failed deliveries are retried automatically: 1 min, 5 min, then 30 min later.
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000];

function privateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)
    );
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return privateAddress(v6.slice(7));
  return v6 === "::1" || v6 === "::" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80");
}

/**
 * In production, refuse webhook targets on loopback/private/link-local
 * addresses so a subscription cannot be used to reach internal services
 * (set WEBHOOK_ALLOW_PRIVATE=1 if your receivers live on a private network).
 * Returns an error message, or null when the URL is acceptable.
 */
export async function webhookUrlProblem(raw: string): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "url must be a valid absolute URL";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "url must be http(s)";
  if (!isProduction() || process.env.WEBHOOK_ALLOW_PRIVATE === "1") return null;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  try {
    const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
    if (addrs.some(privateAddress)) return "url resolves to a private or loopback address";
  } catch {
    return "url host could not be resolved";
  }
  return null;
}

export function newWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString("hex")}`;
}

/** Value for the X-Incidently-Signature header: sha256=<hmac hex of body>. */
export function signPayload(secret: string, body: string): string {
  return `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;
}

/** Does a subscription's events JSON (["*"] or explicit list) cover this event? */
export function subscriptionMatches(eventsJson: string, event: string): boolean {
  try {
    const events = JSON.parse(eventsJson);
    return Array.isArray(events) && (events.includes("*") || events.includes(event));
  } catch {
    return false;
  }
}

type Subscription = { id: string; url: string; secret: string };

async function deliver(sub: Subscription, event: string, body: string, attempt = 1) {
  const delivery = await prisma.webhookDelivery.create({
    data: { subscriptionId: sub.id, event, payload: body, attempt },
  });
  const started = Date.now();
  // pings are manual tests; real events get automatic retries
  const retryDelay = event === "ping" ? undefined : RETRY_DELAYS_MS[attempt - 1];
  const nextRetryAt = retryDelay ? new Date(Date.now() + retryDelay) : null;
  try {
    const problem = await webhookUrlProblem(sub.url);
    if (problem) {
      return await prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: { status: "failed", error: problem, durationMs: 0 },
      });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);
    const res = await fetch(sub.url, {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        "user-agent": "Incidently-Webhook/1.0",
        "x-incidently-event": event,
        "x-incidently-delivery": delivery.id,
        "x-incidently-signature": signPayload(sub.secret, body),
      },
      body,
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    return await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        status: res.ok ? "success" : "failed",
        statusCode: res.status,
        error: res.ok ? null : `HTTP ${res.status}`,
        durationMs: Date.now() - started,
        nextRetryAt: res.ok ? null : nextRetryAt,
      },
    });
  } catch (e) {
    return prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        status: "failed",
        error: e instanceof Error ? (e.name === "AbortError" ? "timeout" : e.message) : String(e),
        durationMs: Date.now() - started,
        nextRetryAt,
      },
    });
  }
}

/** Re-attempts failed deliveries whose retry time has come. Run by the background ticker. */
export async function retryFailedDeliveries(now: Date = new Date()): Promise<number> {
  const due = await prisma.webhookDelivery.findMany({
    where: { status: "failed", nextRetryAt: { lte: now }, subscription: { active: true } },
    include: { subscription: true },
    take: 50,
  });
  for (const d of due) {
    await prisma.webhookDelivery.update({ where: { id: d.id }, data: { nextRetryAt: null } });
    await deliver(d.subscription, d.event, d.payload, d.attempt + 1);
  }
  return due.length;
}

/** Fans an event out to every active, matching subscription. Never throws. */
export async function emitWebhookEvent(event: WebhookEvent, data: Record<string, unknown>) {
  try {
    const subs = await prisma.webhookSubscription.findMany({ where: { active: true } });
    const matching = subs.filter((s) => subscriptionMatches(s.events, event));
    if (matching.length === 0) return [];
    const body = JSON.stringify({ event, timestamp: new Date().toISOString(), data });
    return await Promise.all(matching.map((s) => deliver(s, event, body)));
  } catch (e) {
    console.error("[incidently] webhook emit failed:", e);
    return [];
  }
}

/** Sends a signed ping to one subscription regardless of its event filter. */
export async function sendTestDelivery(subscriptionId: string) {
  const sub = await prisma.webhookSubscription.findUniqueOrThrow({ where: { id: subscriptionId } });
  const body = JSON.stringify({
    event: "ping",
    timestamp: new Date().toISOString(),
    data: { message: "Incidently webhook test — signature is valid if you can verify this body." },
  });
  return deliver(sub, "ping", body);
}

/** Re-sends a past delivery's exact payload as a new delivery attempt. */
export async function redeliver(deliveryId: string) {
  const prior = await prisma.webhookDelivery.findUniqueOrThrow({
    where: { id: deliveryId },
    include: { subscription: true },
  });
  return deliver(prior.subscription, prior.event, prior.payload);
}

/** Compact incident snapshot used as webhook payload data. */
export function incidentSnapshot(incident: {
  number: number;
  title: string;
  severity: string;
  status: string;
  declaredAt: Date;
  resolvedAt?: Date | null;
}, serviceName?: string | null) {
  return {
    incident: `INC-${incident.number}`,
    title: incident.title,
    severity: incident.severity,
    status: incident.status,
    service: serviceName ?? null,
    declared_at: incident.declaredAt.toISOString(),
    resolved_at: incident.resolvedAt ? incident.resolvedAt.toISOString() : null,
  };
}
