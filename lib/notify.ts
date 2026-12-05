// Notification engine.
//
// Every outbound message goes through a provider and is recorded as a
// Notification row, including failures and the provider's error.
//
//   SMS + voice  Twilio   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER
//   email        SMTP     SMTP_URL (or SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS), EMAIL_FROM
//
// A channel whose provider is not configured falls back to the simulator:
// nothing leaves the building, but the message is recorded with status
// "simulated" so the Notifications feed shows what would have been sent.

import crypto from "crypto";
import nodemailer, { type Transporter } from "nodemailer";
import { prisma } from "./db";
import { isHighSeverity } from "./constants";
import { appUrl } from "./config";

export type Channel = "sms" | "voice" | "email" | "slack";

export interface SendRequest {
  channel: Channel;
  recipient: string; // phone / email / channel name
  body: string;
  subject?: string; // email only
  voiceUrl?: string; // voice only: URL Twilio fetches call instructions from
  userId?: string;
  incidentId?: string;
  pageId?: string;
}

interface ProviderResult {
  status: "sent" | "failed" | "simulated";
  provider: string;
  error?: string;
  providerId?: string;
}

// ─── Provider configuration ─────────────────────────────────────────────────

export function twilioConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER,
  );
}

export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_URL || process.env.SMTP_HOST);
}

function emailFrom(): string {
  return process.env.EMAIL_FROM || "Incidently <incidently@localhost>";
}

// ─── Twilio (SMS + voice) ───────────────────────────────────────────────────

function xmlEscape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Spoken call script. With an action URL the callee can press 1 to acknowledge. */
export function voiceTwiml(message: string, gatherActionUrl?: string): string {
  const say = `<Say voice="alice">${xmlEscape(message)}</Say>`;
  if (!gatherActionUrl) return `<Response>${say}<Pause length="1"/>${say}</Response>`;
  return (
    `<Response><Gather numDigits="1" timeout="8" action="${xmlEscape(gatherActionUrl)}" method="POST">` +
    `${say}<Say voice="alice">Press 1 to acknowledge.</Say></Gather>` +
    `<Gather numDigits="1" timeout="8" action="${xmlEscape(gatherActionUrl)}" method="POST">` +
    `${say}<Say voice="alice">Press 1 to acknowledge.</Say></Gather>` +
    `<Say voice="alice">No response received. Goodbye.</Say></Response>`
  );
}

async function twilioSend(req: SendRequest): Promise<ProviderResult> {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const token = process.env.TWILIO_AUTH_TOKEN!;
  const from = process.env.TWILIO_FROM_NUMBER!;
  const auth = Buffer.from(`${sid}:${token}`).toString("base64");

  const form =
    req.channel === "sms"
      ? new URLSearchParams({ To: req.recipient, From: from, Body: req.body })
      : req.voiceUrl
        ? new URLSearchParams({ To: req.recipient, From: from, Url: req.voiceUrl, Method: "POST" })
        : new URLSearchParams({ To: req.recipient, From: from, Twiml: voiceTwiml(req.body) });
  const resource = req.channel === "sms" ? "Messages" : "Calls";

  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/${resource}.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { sid?: string };
      return { status: "sent", provider: "twilio", providerId: data.sid };
    }
    const data = (await res.json().catch(() => ({}))) as { message?: string; code?: number };
    return {
      status: "failed",
      provider: "twilio",
      error: `HTTP ${res.status}${data.message ? `: ${data.message}` : ""}${data.code ? ` (code ${data.code})` : ""}`,
    };
  } catch (e) {
    return { status: "failed", provider: "twilio", error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Verifies X-Twilio-Signature on an inbound webhook: base64 HMAC-SHA1, keyed
 * with the auth token, over the full URL followed by each POST parameter
 * name and value in name order.
 */
export function validTwilioSignature(
  authToken: string,
  signature: string | null,
  url: string,
  params: Record<string, string>,
): boolean {
  if (!signature) return false;
  const data = Object.keys(params)
    .sort()
    .reduce((acc, key) => acc + key + params[key], url);
  const expected = crypto.createHmac("sha1", authToken).update(data).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ─── SMTP (email) ───────────────────────────────────────────────────────────

let transporter: Transporter | null = null;
let transporterKey = "";

function smtpTransport(): Transporter {
  const key = `${process.env.SMTP_URL}|${process.env.SMTP_HOST}|${process.env.SMTP_PORT}|${process.env.SMTP_USER}`;
  if (transporter && key === transporterKey) return transporter;
  transporterKey = key;
  if (process.env.SMTP_URL) {
    transporter = nodemailer.createTransport(process.env.SMTP_URL);
  } else {
    const port = Number(process.env.SMTP_PORT ?? 587);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
    });
  }
  return transporter;
}

async function smtpSend(req: SendRequest): Promise<ProviderResult> {
  try {
    const info = await smtpTransport().sendMail({
      from: emailFrom(),
      to: req.recipient,
      subject: req.subject ?? req.body.slice(0, 120),
      text: req.body,
    });
    return { status: "sent", provider: "smtp", providerId: info.messageId };
  } catch (e) {
    return { status: "failed", provider: "smtp", error: e instanceof Error ? e.message : String(e) };
  }
}

// ─── Engine ─────────────────────────────────────────────────────────────────

async function dispatch(req: SendRequest): Promise<ProviderResult> {
  if ((req.channel === "sms" || req.channel === "voice") && twilioConfigured()) return twilioSend(req);
  if (req.channel === "email" && smtpConfigured()) return smtpSend(req);
  return { status: "simulated", provider: "simulator" };
}

export async function send(req: SendRequest) {
  const result = await dispatch(req);
  if (result.status === "failed") {
    console.error(`[incidently] ${req.channel} to ${req.recipient} failed via ${result.provider}: ${result.error}`);
  }
  return prisma.notification.create({
    data: {
      channel: req.channel,
      recipient: req.recipient,
      body: req.body,
      status: result.status,
      provider: result.provider,
      error: result.error?.slice(0, 500) ?? null,
      providerId: result.providerId ?? null,
      userId: req.userId,
      incidentId: req.incidentId,
      pageId: req.pageId,
    },
  });
}

/** Transactional email (invites, password resets). Returns whether it really left. */
export async function sendEmail(opts: { to: string; subject: string; text: string; userId?: string }) {
  const n = await send({ channel: "email", recipient: opts.to, subject: opts.subject, body: opts.text, userId: opts.userId });
  return { delivered: n.status === "sent", status: n.status };
}

/** Channels a page to this user will use, for timeline messages. */
export function pageChannels(user: { phone: string | null }, severity: string): Channel[] {
  const channels: Channel[] = [];
  if (user.phone) {
    channels.push("sms");
    if (isHighSeverity(severity)) channels.push("voice");
  }
  channels.push("email");
  return channels;
}

/**
 * Page a user on every channel they have: SMS (plus a voice call for
 * SEV0–SEV2) when they have a phone number, and always email. Each message
 * carries the page's acknowledge link when APP_URL is configured.
 */
export async function pageUser(opts: {
  userId: string;
  incidentId: string;
  pageId: string;
  severity: string;
  incidentNumber: number;
  title: string;
  ackToken?: string | null;
}) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: opts.userId } });
  const base = appUrl();
  const ackLink = base && opts.ackToken ? `${base}/ack/${opts.ackToken}` : null;
  const headline = `${opts.severity.toUpperCase()} INC-${opts.incidentNumber}: ${opts.title}`;
  const common = { userId: user.id, incidentId: opts.incidentId, pageId: opts.pageId };

  const sends: Promise<{ status: string }>[] = [];
  for (const channel of pageChannels(user, opts.severity)) {
    if (channel === "sms") {
      sends.push(
        send({
          ...common,
          channel,
          recipient: user.phone!,
          body: ackLink
            ? `[Incidently] ${headline}. You are being paged. Reply ACK or open ${ackLink}`
            : `[Incidently] ${headline}. You are being paged — acknowledge in the app.`,
        }),
      );
    } else if (channel === "voice") {
      sends.push(
        send({
          ...common,
          channel,
          recipient: user.phone!,
          body: `This is Incidently. You are being paged for ${opts.severity.replace("sev", "sev ")} incident ${opts.incidentNumber}: ${opts.title}.`,
          voiceUrl: base && opts.ackToken ? `${base}/api/twilio/voice/${opts.ackToken}` : undefined,
        }),
      );
    } else {
      sends.push(
        send({
          ...common,
          channel: "email",
          recipient: user.email,
          subject: `[PAGE] ${headline}`,
          body:
            `You are being paged for ${headline}.\n\n` +
            (ackLink ? `Acknowledge: ${ackLink}\n` : "Acknowledge in the app.\n") +
            (base ? `Incident room: ${base}/incidents/${opts.incidentId}\n` : ""),
        }),
      );
    }
  }
  const results = await Promise.all(sends);
  const delivered = results.some((r) => r.status !== "failed");
  if (!delivered) {
    await prisma.incidentEvent.create({
      data: {
        incidentId: opts.incidentId,
        kind: "escalated",
        message: `Could not reach ${user.name} on any channel — every notification failed. Page someone else.`,
      },
    });
  }
  return { delivered };
}
