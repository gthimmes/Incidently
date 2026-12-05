import { getJiraConfig } from "@/lib/jira";
import { prisma } from "@/lib/db";
import { getIngestToken } from "@/lib/alerts";
import { readinessChecks } from "@/lib/ops";
import { appUrl } from "@/lib/config";
import { smtpConfigured, twilioConfigured } from "@/lib/notify";
import { slackMode } from "@/lib/slack";
import { SEVERITIES } from "@/lib/constants";
import JiraSettings from "./JiraSettings";
import ApiKeysPanel from "./ApiKeysPanel";
import WebhooksPanel from "./WebhooksPanel";
import ReadinessPanel from "./ReadinessPanel";
import ChecklistTemplatesPanel from "./ChecklistTemplatesPanel";
import IngestTokenPanel from "./IngestTokenPanel";
import LocalTime from "@/components/LocalTime";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

function ModeBadge({ live, liveLabel = "Live" }: { live: boolean; liveLabel?: string }) {
  return (
    <span
      className={`ml-auto px-2.5 py-1 rounded-full text-xs font-medium ${
        live ? "bg-green-500/15 text-green-400" : "bg-yellow-500/15 text-yellow-400"
      }`}
    >
      {live ? liveLabel : "Simulation mode"}
    </span>
  );
}

export default async function SettingsPage() {
  await requireUser("admin");
  const [cfg, apiKeys, hooks, checks, ingestToken, templates, auditLog] = await Promise.all([
    getJiraConfig(),
    prisma.apiKey.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.webhookSubscription.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        deliveries: { orderBy: { createdAt: "desc" }, take: 5 },
        _count: { select: { deliveries: true } },
      },
    }),
    readinessChecks(),
    getIngestToken(),
    prisma.checklistTemplate.findMany({ include: { items: { orderBy: { order: "asc" } } } }),
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
  ]);
  const twilioLive = twilioConfigured();
  const emailLive = smtpConfigured();
  const slack = slackMode();
  const base = appUrl();

  return (
    <div className="space-y-8 animate-in max-w-3xl">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-dim text-sm mt-0.5">Readiness, integrations and delivery providers.</p>
      </header>

      <ReadinessPanel checks={checks} />

      <section className="card p-5 space-y-3">
        <div className="flex items-center gap-3">
          <span className="text-2xl">📞</span>
          <div>
            <h2 className="font-semibold">SMS & Voice — Twilio</h2>
            <p className="text-dim text-sm">Phone paging for on-call responders.</p>
          </div>
          <ModeBadge live={twilioLive} />
        </div>
        <div className="rounded-lg bg-elevated border border-line p-4 text-sm text-dim leading-relaxed space-y-2">
          {twilioLive ? (
            <p>
              SMS and voice pages are delivered from{" "}
              <span className="font-mono text-ink">{process.env.TWILIO_FROM_NUMBER}</span>. SEV0–SEV2 pages get an
              SMS and a phone call; lower severities get SMS only.
            </p>
          ) : (
            <>
              <p>
                <span className="text-yellow-400 font-medium">Nothing is being sent.</span> SMS and voice pages are
                recorded in the <a href="/notifications" className="text-accent hover:underline">Notifications feed</a>{" "}
                exactly as they would be delivered, but no phone rings.
              </p>
              <p>To go live, set these in the environment and restart:</p>
              <pre className="font-mono text-xs bg-panel rounded-lg p-3 text-ink/80">{`TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=your_auth_token
TWILIO_FROM_NUMBER=+15551234567`}</pre>
            </>
          )}
          <p className="text-xs">
            To let responders acknowledge by replying <span className="font-mono">ACK</span> or pressing 1 on a call,
            set the Twilio number&apos;s incoming-message webhook to{" "}
            <code className="font-mono bg-panel px-1 rounded">{base ?? "<APP_URL>"}/api/twilio/sms</code> (HTTP POST).
            {!base && " This needs APP_URL to be set."}
          </p>
        </div>
      </section>

      <section className="card p-5 space-y-3">
        <div className="flex items-center gap-3">
          <span className="text-2xl">✉️</span>
          <div>
            <h2 className="font-semibold">Email — SMTP</h2>
            <p className="text-dim text-sm">Page emails, invitations and password resets.</p>
          </div>
          <ModeBadge live={emailLive} />
        </div>
        <div className="rounded-lg bg-elevated border border-line p-4 text-sm text-dim leading-relaxed space-y-2">
          {emailLive ? (
            <p>
              Email is delivered as <span className="font-mono text-ink">{process.env.EMAIL_FROM ?? "(EMAIL_FROM not set)"}</span>.
            </p>
          ) : (
            <>
              <p>Emails are only recorded, not sent. To go live, set these and restart:</p>
              <pre className="font-mono text-xs bg-panel rounded-lg p-3 text-ink/80">{`SMTP_URL=smtps://user:password@smtp.example.com:465
EMAIL_FROM="Incidently <incidents@yourcompany.com>"`}</pre>
            </>
          )}
        </div>
      </section>

      <section className="card p-5 space-y-3">
        <div className="flex items-center gap-3">
          <span className="text-2xl">💼</span>
          <div>
            <h2 className="font-semibold">Slack</h2>
            <p className="text-dim text-sm">Incident broadcasts and per-incident channels.</p>
          </div>
          <ModeBadge live={slack !== "simulator"} liveLabel={slack === "bot" ? "Live · bot" : "Live · webhook"} />
        </div>
        <div className="rounded-lg bg-elevated border border-line p-4 text-sm text-dim leading-relaxed space-y-2">
          {slack === "bot" && (
            <p>
              Posting to <span className="font-mono text-ink">{process.env.SLACK_CHANNEL ?? "#incidents"}</span> and
              opening a dedicated <span className="font-mono">#inc-…</span> channel for every incident.
            </p>
          )}
          {slack === "webhook" && (
            <p>
              Posting incident broadcasts through an incoming webhook. Set <code className="font-mono">SLACK_BOT_TOKEN</code>{" "}
              instead to also get a dedicated channel per incident.
            </p>
          )}
          {slack === "simulator" && (
            <>
              <p>Slack messages are only recorded, not sent. Choose one:</p>
              <pre className="font-mono text-xs bg-panel rounded-lg p-3 text-ink/80">{`# full: broadcasts + a channel per incident
SLACK_BOT_TOKEN=xoxb-...
SLACK_CHANNEL=#incidents

# or broadcasts only
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...`}</pre>
            </>
          )}
        </div>
      </section>

      <IngestTokenPanel token={ingestToken} origin={base ?? ""} fixedByEnv={Boolean(process.env.INGEST_TOKEN)} />

      <JiraSettings
        initial={{
          baseUrl: cfg.baseUrl,
          email: cfg.email,
          apiToken: cfg.apiToken ? "•••" : "",
          projectKey: cfg.projectKey,
          mockMode: cfg.mockMode,
        }}
      />

      <ChecklistTemplatesPanel
        templates={Object.entries(SEVERITIES).map(([severity, sev]) => {
          const t = templates.find((x) => x.severity === severity);
          return { severity, label: sev.label, name: t?.name ?? "", items: t?.items.map((i) => i.text) ?? [] };
        })}
      />

      <WebhooksPanel
        hooks={hooks.map((h) => ({
          id: h.id,
          name: h.name,
          url: h.url,
          events: h.events,
          active: h.active,
          createdAt: h.createdAt.toISOString(),
          deliveryCount: h._count.deliveries,
          deliveries: h.deliveries.map((d) => ({
            id: d.id,
            event: d.event,
            status: d.status,
            statusCode: d.statusCode,
            durationMs: d.durationMs,
            createdAt: d.createdAt.toISOString(),
          })),
        }))}
      />

      <ApiKeysPanel
        keys={apiKeys.map((k) => ({
          id: k.id,
          name: k.name,
          prefix: k.prefix,
          revoked: k.revoked,
          lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
          createdAt: k.createdAt.toISOString(),
        }))}
      />

      <section className="card p-5 space-y-3" data-testid="audit-log">
        <div className="flex items-center gap-3">
          <span className="text-2xl">🧾</span>
          <div>
            <h2 className="font-semibold">Audit log</h2>
            <p className="text-dim text-sm">Recent changes to people, on-call configuration and integrations.</p>
          </div>
        </div>
        {auditLog.length === 0 ? (
          <p className="text-sm text-dim">No configuration changes recorded yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-elevated text-sm">
            {auditLog.map((a) => (
              <li key={a.id} className="px-4 py-2 flex items-baseline gap-3">
                <span className="font-mono text-xs text-accent shrink-0 w-44 truncate">{a.action}</span>
                <span className="min-w-0 flex-1 truncate">
                  {a.target}
                  {a.detail && <span className="text-dim"> — {a.detail}</span>}
                </span>
                <span className="text-xs text-dim shrink-0">
                  {a.actorName} · <LocalTime date={a.createdAt} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
