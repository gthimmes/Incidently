# Deploying Incidently

This is the runbook for putting Incidently into service. Work through it in order; `Settings → System readiness` in the running app tells you what is still missing.

## 1. How it runs (read this first)

- **One process, one instance.** The escalation job, webhook retries and pruning run inside the server process. Run exactly one container/VM. Do not put it on a serverless platform (nothing would stay alive to escalate pages) and do not run two replicas (pages would be sent twice).
- **SQLite on a persistent disk.** The whole database is one file. Put it on a volume that survives restarts, and back it up (section 7).
- **TLS in front.** Terminate https at a load balancer or reverse proxy and forward to port 3000. Forward the `Host` header or set `X-Forwarded-Host`; requests are also accepted when their origin matches `APP_URL`.
- **It must be reachable from the public internet** if you want acknowledge links to work from phones and Twilio to deliver SMS replies. If you keep it on a private network/VPN, responders can only acknowledge from inside it, and SMS-reply acknowledgement will not work.

An incident tool should not share fate with what it monitors: host it somewhere that stays up when your main platform is down.

## 2. Configure the environment

Copy `.env.example` to `.env` and fill it in. The minimum for real use:

| Variable | Why |
| --- | --- |
| `APP_URL` | Public https URL. Needed for acknowledge links, invitations, SSO and Twilio webhooks; also makes session cookies `Secure`. |
| `ORG_NAME` | Shown on the status page and in emails. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Real SMS and voice pages. |
| `SMTP_URL` (or `SMTP_HOST`…), `EMAIL_FROM` | Real email: pages, invites, password resets. |

Recommended: Google sign-in (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SSO_ALLOWED_DOMAIN`), Slack (`SLACK_BOT_TOKEN`, `SLACK_CHANNEL`), and `SETUP_TOKEN` if the instance is internet-facing before you complete setup.

The status page at `/status` is public by default (service names, health, and incidents marked *Public*). Set `STATUS_PAGE_PRIVATE=1` if nobody outside the company should see it.

Keep secrets in your platform's secret store, not in the image.

## 3. Start it

### Docker (recommended)

```bash
docker compose up -d --build
```

The image applies database migrations on every start, stores the database at `/data/incidently.db` on the `incidently-data` volume, and exposes a health check.

### Without Docker

```bash
npm ci
npx prisma migrate deploy
npm run build
NODE_ENV=production DATABASE_URL=file:/var/lib/incidently/incidently.db npm start
```

Use an absolute `DATABASE_URL`. Run it under a process supervisor (systemd, pm2) so it restarts.

### Check it

```bash
curl https://incidents.example.com/api/health
# {"status":"ok","database":"ok","escalation_ticker":"ok",...}
```

Point your uptime monitor at `/api/health`. It returns 503 if the database is unreachable or the escalation job has stalled — the one failure that silently stops pages from escalating.

On startup the server logs a `WARNING` line for each readiness check that is failing.

## 4. Create the first admin

Either open the site — a fresh instance redirects to `/setup` — or from a shell:

```bash
docker compose exec incidently npx tsx scripts/create-admin.ts you@example.com "Your Name"
```

The command prints a one-time set-password link. It is also how you recover if every admin is locked out.

With Google sign-in configured there is no `/setup` page: the first person to sign in with an allowed-domain account becomes the admin.

## 5. Put your organisation in

Do these in order, all in the UI:

1. **Team** — add everyone who responds or needs visibility. Give responders the *Responder* role and make sure each has a **mobile number** (they can add it under Profile).
2. **On-Call → New schedule** — one per rotation: name, hand-off length, and the order of people.
3. **On-Call → New policy** — who is paged at each level and how long to wait. A typical policy: level 1 the primary schedule (5 min), level 2 the secondary schedule (10 min), level 3 an engineering lead.
4. **On-Call → Default policy** — pick the policy that should catch incidents declared without a service.
5. **Services → New service** — the systems you run, each with a tier and an escalation policy. The slug is what monitoring tools and the API use.
6. **Settings → Response checklists** — adjust the per-severity checklists to your process.
7. **Runbooks** — attach at least one to every tier-1 service.

Then open **Settings → System readiness**. Every line should be green before you depend on it.

## 6. Wire the providers

### Twilio (SMS + voice)

1. Buy a number with SMS and voice capability; set the three `TWILIO_*` variables.
2. In the Twilio console, on that number, set **A message comes in** to `POST <APP_URL>/api/twilio/sms`. This is what makes replying **ACK** work.
3. Nothing to configure for calls: each call fetches its script from `<APP_URL>/api/twilio/voice/<token>` and "press 1" posts back to the same address.

Incidently verifies Twilio's request signature against `APP_URL`, so `APP_URL` must be exactly the address Twilio calls (scheme, host, no trailing slash).

US numbers need A2P 10DLC registration before carriers will deliver SMS reliably; start that early.

### SMTP

Any SMTP relay works (Google Workspace relay, Amazon SES, Postmark, SendGrid). Set `SMTP_URL` and a `EMAIL_FROM` address the relay is allowed to send as.

### Google sign-in

Create an OAuth client of type *Web application* with redirect URI `<APP_URL>/api/auth/google/callback`. Set `SSO_ALLOWED_DOMAIN` to your Workspace domain — without it any Google account can sign in. New people get `SSO_DEFAULT_ROLE` (default *responder*); set `SSO_AUTO_PROVISION=0` to require an admin to add each person first.

### Slack

Create an app with bot scopes `chat:write`, `channels:manage`, `channels:read`, `users:read.email`, install it, invite the bot to your broadcast channel, and set `SLACK_BOT_TOKEN` and `SLACK_CHANNEL`. Each incident then gets its own `#inc-NNNN-…` channel, with the declarer and paged responders invited by email match.

### Monitoring tools

`Settings → Alert ingestion` shows the endpoint and token. Send JSON to `POST /api/ingest`:

```json
{ "title": "Checkout 5xx above 5%", "severity": "critical", "service": "payments", "dedup_key": "checkout-5xx", "source": "datadog" }
```

`critical` on a tier-1 service declares a SEV1 and pages on-call with nobody in the loop, so test with `warning` first. Rotate the token from the same panel.

### Jira

`Settings → Jira Cloud`: site URL, account email, API token, project key; turn mock mode off and use **Test connection**.

## 7. Backups and restore

```bash
docker compose exec incidently npx tsx scripts/backup.ts /data/backups
```

This takes a consistent copy while the app is running, verifies it, and keeps the newest 14 (`BACKUP_KEEP`). Schedule it (cron, at least daily) and **copy the backups off the host** — a backup on the same disk does not survive losing the disk.

To restore: stop the app, replace the database file with a backup, start the app.

## 8. Upgrades

```bash
git pull
docker compose up -d --build     # migrations are applied on start
```

Take a backup first. If a database was originally created with `prisma db push` (the old quick start) rather than migrations, baseline it once before the first `migrate deploy`:

```bash
npx prisma migrate resolve --applied 20261205000000_init
```

## 9. Operating notes

- **Before you go live, run a drill.** Declare a SEV1 on a test service and confirm the on-call person's phone actually rings, the acknowledge link works from a phone on mobile data, and an unacknowledged page reaches level 2.
- **Offboarding:** deactivate the person on the Team page. They are signed out everywhere, cannot sign in, and are never paged; their history is kept. Check the On-Call page afterwards for schedules or policy levels that now have nobody.
- **Retention:** webhook delivery logs, non-incident notifications and resolved standalone alerts are pruned after `RETENTION_DAYS` (180). Incident records are never deleted.
- **Demo tooling** (sample-alert buttons, `/api/dev/echo`) is disabled when `NODE_ENV=production`.
- **Secrets at rest:** the Jira API token and webhook signing secrets are stored in the database unencrypted. Protect the database file and its backups accordingly.

## Known limits

- Single instance, single region, SQLite. There is no high-availability mode.
- Login throttling is held in memory, so it resets on restart.
- No mobile app or push notifications; paging is SMS, voice and email.
- The status page has no subscriber notifications.
