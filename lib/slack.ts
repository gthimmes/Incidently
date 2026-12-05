// Slack integration, in three modes chosen by environment:
//
//   SLACK_BOT_TOKEN (+ SLACK_CHANNEL)  full: posts to the broadcast channel
//                                      and opens a dedicated #inc-NNNN channel
//                                      per incident
//   SLACK_WEBHOOK_URL                  broadcast only, via an incoming webhook
//   neither                            simulator: messages are only recorded
//                                      in the Notifications feed
//
// Slack failures never break incident handling; they are recorded as failed
// notifications.

import { prisma } from "./db";

export type SlackMode = "bot" | "webhook" | "simulator";

export function slackMode(): SlackMode {
  if (process.env.SLACK_BOT_TOKEN) return "bot";
  if (process.env.SLACK_WEBHOOK_URL) return "webhook";
  return "simulator";
}

function broadcastChannel(): string {
  return process.env.SLACK_CHANNEL || "#incidents";
}

// Slack's Web API accepts form-encoded POSTs for every method (JSON bodies only for some).
async function slackApi(method: string, args: Record<string, string>): Promise<{ ok: boolean; error?: string; [k: string]: unknown }> {
  try {
    const res = await fetch(`https://slack.com/api/${method}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.SLACK_BOT_TOKEN}`,
        "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
      },
      body: new URLSearchParams(args),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return (await res.json()) as { ok: boolean; error?: string };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function record(recipient: string, text: string, result: { ok: boolean; error?: string } | null, provider: string, incidentId?: string) {
  await prisma.notification.create({
    data: {
      channel: "slack",
      recipient,
      body: text,
      status: result === null ? "simulated" : result.ok ? "sent" : "failed",
      provider,
      error: result && !result.ok ? (result.error ?? "unknown error") : null,
      incidentId,
    },
  });
}

/** Post to the broadcast channel and, when the incident has one, its own channel. */
export async function broadcastToSlack(opts: { text: string; incidentId?: string }): Promise<void> {
  try {
    const mode = slackMode();
    if (mode === "simulator") {
      await record(broadcastChannel(), opts.text, null, "simulator", opts.incidentId);
      return;
    }
    if (mode === "webhook") {
      let result: { ok: boolean; error?: string };
      try {
        const res = await fetch(process.env.SLACK_WEBHOOK_URL!, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: opts.text }),
          signal: AbortSignal.timeout(10_000),
        });
        result = res.ok ? { ok: true } : { ok: false, error: `HTTP ${res.status}` };
      } catch (e) {
        result = { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
      await record(broadcastChannel(), opts.text, result, "slack-webhook", opts.incidentId);
      return;
    }

    const targets = [broadcastChannel()];
    if (opts.incidentId) {
      const inc = await prisma.incident.findUnique({
        where: { id: opts.incidentId },
        select: { slackChannelId: true },
      });
      if (inc?.slackChannelId) targets.push(inc.slackChannelId);
    }
    for (const channel of targets) {
      const result = await slackApi("chat.postMessage", { channel, text: opts.text });
      await record(channel, opts.text, result, "slack", opts.incidentId);
    }
  } catch (e) {
    console.error("[incidently] slack broadcast failed:", e);
  }
}

export function incidentChannelName(number: number, title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .split("-")
    .slice(0, 4)
    .join("-");
  return `inc-${number}${slug ? `-${slug}` : ""}`.slice(0, 80);
}

/**
 * Opens a dedicated channel for an incident and invites the given people
 * (matched to Slack accounts by email). Bot mode only; returns null otherwise
 * or on failure. Needs the channels:manage, chat:write and users:read.email scopes.
 */
export async function openIncidentChannel(opts: {
  number: number;
  title: string;
  inviteEmails?: string[];
}): Promise<{ id: string; name: string } | null> {
  if (slackMode() !== "bot") return null;
  let name = incidentChannelName(opts.number, opts.title);
  let created = await slackApi("conversations.create", { name });
  if (!created.ok && created.error === "name_taken") {
    name = `${name.slice(0, 74)}-${Date.now().toString(36).slice(-5)}`;
    created = await slackApi("conversations.create", { name });
  }
  const channel = created.channel as { id?: string; name?: string } | undefined;
  if (!created.ok || !channel?.id) {
    console.error(`[incidently] could not create Slack channel ${name}: ${created.error}`);
    return null;
  }
  await inviteToIncidentChannel(channel.id, opts.inviteEmails ?? []);
  return { id: channel.id, name: `#${channel.name ?? name}` };
}

export async function inviteToIncidentChannel(channelId: string, emails: string[]): Promise<void> {
  if (slackMode() !== "bot" || emails.length === 0) return;
  const ids: string[] = [];
  for (const email of [...new Set(emails)]) {
    const found = await slackApi("users.lookupByEmail", { email });
    const id = (found.user as { id?: string } | undefined)?.id;
    if (found.ok && id) ids.push(id);
  }
  if (ids.length) await slackApi("conversations.invite", { channel: channelId, users: ids.join(",") });
}
