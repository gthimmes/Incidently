# Incidently ⚡

**Declare, respond, learn.** An incident management platform in the spirit of incident.io and PagerDuty: declare incidents, page on-call responders, publish status updates, run blameless postmortems, and track remediations to done.

- **Running it for real?** Read [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). It covers the environment, Docker, first-run setup, Twilio/SMTP/Slack/Google wiring, backups and upgrades.
- **Just trying it?** Follow the quick start below.

## Quick start (local demo)

```bash
npm install
npx prisma migrate deploy   # create the SQLite database
npx tsx prisma/seed.ts      # load demo data (7 users, 6 services, incidents + postmortems)
npm run dev                 # → http://localhost:3000
```

Sign in as `glenn.thimmes@aiwyn.ai` (admin), `maya@aiwyn.ai` (responder) or `olivia@aiwyn.ai` (observer). Every demo user's password is `incidently-demo` (override with `SEED_PASSWORD`).

To start empty instead, skip the seed: the first visit lands on `/setup`, where you create the first admin.

> The seed **wipes the database**. It refuses to run with `NODE_ENV=production` unless you pass `--force`.

## What works out of the box, and what needs wiring

Nothing below needs configuration to try. Each channel is live only once its provider is set; until then messages are recorded in the Notifications feed but **nothing leaves the building**. `Settings → System readiness` shows the live state of every item.

| Capability | Without configuration | To make it real |
| --- | --- | --- |
| Sign-in | Email + password | Optional Google Workspace SSO (`GOOGLE_CLIENT_ID`, …) |
| SMS + voice pages | Simulated | Twilio (`TWILIO_*`) |
| Email (pages, invites, resets) | Simulated | SMTP (`SMTP_URL`, `EMAIL_FROM`) |
| Acknowledge from phone | Off | `APP_URL` + Twilio inbound webhook |
| Slack | Simulated | `SLACK_BOT_TOKEN` (or `SLACK_WEBHOOK_URL`) |
| Jira | Mock issues | Site URL + API token in Settings |

## Features

### 🔐 Sign-in, roles and audit
- Password sign-in with server-side sessions, one-time invite/reset links, login throttling, optional Google Workspace SSO restricted to your domain
- Three roles enforced on every page and API route: **Admin** (configuration), **Responder** (run incidents), **Observer** (read-only)
- Every action is attributed to the signed-in person; configuration changes go to an audit log

### 🚨 Incident lifecycle
- **Declare** with severity (SEV0–SEV4), affected service, summary and public/internal visibility — the declarer becomes Incident Commander and level 1 of the escalation policy is paged
- **Status workflow**: Triage → Investigating → Identified → Monitoring → Resolved, with reopen
- **Response roles**: Incident Commander, Comms Lead, Ops Lead, Scribe
- **Live timeline** of every event; the room refreshes itself so several responders stay in sync
- **Status updates** published to stakeholders and the public status page

### 📟 On-call & escalation
- Schedules are an ordered rotation with a hand-off length; who is on call is computed, so coverage never runs out
- One-click **overrides** layered on top, ended early when no longer needed
- Multi-level escalation policies (schedules or people per level, per-level timeout, optional repeats), editable in the UI
- A background job escalates unacknowledged pages every minute, skips levels with nobody to page, and reports loudly when a policy is exhausted
- A **default policy** covers incidents with no service; **Page someone…** summons a specific person

### 📱 Paging and acknowledgement
- SMS + voice (Twilio) and email (SMTP); SEV0–SEV2 add a phone call
- Acknowledge from the in-app banner, the link in the SMS/email, by replying **ACK**, or by pressing **1** on the call
- Every delivery, simulated or real, is logged with the provider's error if it failed

### 📖 Postmortems and ✅ remediations
- Postmortem drafts auto-created for SEV0–SEV2 on resolve; blameless template and review workflow
- Action items with owners, priorities and due dates; kanban board; one-click push to Jira Cloud

### 📡 Alerts, 📘 runbooks, 🎯 SLOs
- Token-secured ingest webhook with dedup and promotion rules (critical alert on a tier-1 service → SEV1 incident, paged automatically)
- Markdown runbooks surfaced in the incident room for the affected service
- One availability SLO per service with a live error-budget bar

### 🔌 Integrations
- **Public REST API** (`/api/v1`) with hashed API keys
- **Outbound webhooks**: HMAC-signed, logged, retried with backoff, redeliverable
- **Slack**: broadcasts, plus a dedicated channel per incident with a bot token
- **CSV export** of incident history with MTTA/MTTR

### 🌐 Status page and 📊 analytics
- Public status page (no sign-in) with component health, active public incidents and planned maintenance
- MTTA / MTTR, incident volume, severity and service breakdowns, on-call load

## Testing

```bash
npm run test:unit          # engines against throwaway SQLite databases built from the migrations
npm run test:integration   # every API route over real HTTP (needs the app running)
npm run test:e2e           # Playwright journeys in a real browser (starts the app if needed)
npm run test:all
```

CI (GitHub Actions) runs typecheck → lint → unit → production build → integration → E2E.

- **Unit** (`tests/unit/`): authentication, roles, rotation math, escalation (repeats, exhaustion, acknowledgement), paging fan-out, Twilio and Slack adapters with `fetch` mocked, webhook signing and retries, checklists, SLO and maintenance maths.
- **Integration** (`tests/integration/`): signed-out refusal for every route, the role matrix, attribution, team/service/schedule/policy administration, incident handling and validation. Reseeds before and after.
- **E2E** (`e2e/`): sign-in and read-only access, inviting a teammate, building on-call coverage from nothing and being paged by it, and the full incident journey.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Prisma 7 + SQLite

## Architecture notes

- `lib/auth-core.ts`, `lib/auth.ts`, `lib/api.ts` — passwords, sessions, and the wrapper every API route uses for authentication, role checks and error handling
- `lib/actions.ts` — incident operations shared by the UI, public API, alert ingestion and phone acknowledgement
- `lib/escalation.ts` — rotation maths, who-is-on-call, paging and the escalation sweep
- `lib/notify.ts`, `lib/slack.ts` — delivery providers (simulator ⇄ Twilio / SMTP / Slack)
- `lib/ops.ts` — readiness checks and housekeeping
- `instrumentation.ts` — the in-process background ticker (escalation, webhook retries, pruning)
- `proxy.ts` — redirects signed-out visitors to `/login` (pages and routes still verify the session themselves)
- `prisma/schema.prisma`, `prisma/migrations/` — the data model and its migrations

Incidently runs as **one long-lived server process** with a SQLite file. See the deployment guide for what that means operationally.
