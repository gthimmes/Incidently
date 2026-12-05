import type { HelpContent } from "help-navigator";

// The in-app help corpus. Plain data: categories + markdown articles.
// Rendered by the help-navigator widget mounted in app/layout.tsx.
export const helpContent: HelpContent = {
  categories: [
    {
      id: "getting-started",
      title: "Getting started",
      icon: "🚀",
      description: "What Incidently is and how a response flows end to end.",
    },
    {
      id: "incidents",
      title: "Incidents",
      icon: "🚨",
      description: "Declaring, running, and resolving incidents.",
    },
    {
      id: "oncall",
      title: "On-call & escalation",
      icon: "📟",
      description: "Rotations, escalation policies, overrides, and paging.",
    },
    {
      id: "alerts",
      title: "Alerts & ingestion",
      icon: "📡",
      description: "Webhook ingestion, dedup, and promotion rules.",
    },
    {
      id: "learning",
      title: "Postmortems & remediations",
      icon: "📖",
      description: "Blameless postmortems and tracking fixes to done.",
    },
    {
      id: "platform",
      title: "Services, runbooks & status",
      icon: "🧭",
      description: "Service catalog, runbooks, maintenance, and the status page.",
    },
    {
      id: "admin",
      title: "Settings & integrations",
      icon: "⚙️",
      description: "Sign-in, team and roles, readiness, Jira, API keys, and webhooks.",
    },
  ],
  articles: [
    // ---------- Getting started ----------
    {
      id: "welcome",
      title: "Incidently in five minutes",
      category: "getting-started",
      featured: true,
      tags: ["overview", "tour", "basics"],
      body: `Incidently is your team's incident response hub: **declare, respond, learn.**

## The response loop

1. **Declare** an incident (or let an alert promote itself) — on-call is paged instantly
2. **Respond** in the incident room: statuses, roles, timeline, status updates
3. **Resolve** — SEV0–SEV2 incidents auto-create a postmortem
4. **Learn** — publish the postmortem and track remediations to done

## Where things live

- **Dashboard** — open incidents, on-call now, recent activity
- **Incidents** — every incident, past and present
- **Alerts** — the raw feed from your monitoring tools
- **On-Call** — rotations, escalation policies, overrides

> Press **F1** anytime to open this help panel, or **Ctrl+K** for the command palette.`,
      related: ["declare-incident", "incident-room", "oncall-overview"],
    },
    {
      id: "dashboard",
      title: "Reading the dashboard",
      category: "getting-started",
      tags: ["dashboard", "overview"],
      body: `The dashboard is the at-a-glance state of your world:

- **Open incidents** with severity, status, and elapsed time
- **Who is on call right now** across every rotation
- **Recent activity** so you can catch up after being away

Everything links through — click an incident to enter its room, a rotation to see its schedule.

If the board is empty, that's the goal. Enjoy it while it lasts.`,
      related: ["welcome", "declare-incident"],
    },
    {
      id: "command-palette",
      title: "Keyboard shortcuts & command palette",
      category: "getting-started",
      tags: ["shortcuts", "keyboard", "productivity"],
      body: `- **Ctrl+K** (or **Cmd+K**) — open the command palette: jump to any page, incident, or runbook by typing
- **F1** — toggle this help panel
- **Esc** — close panels and dialogs

The command palette searches incidents, services, and runbooks in one box — fastest way to move during a live incident.`,
    },

    // ---------- Incidents ----------
    {
      id: "declare-incident",
      title: "Declaring an incident",
      category: "incidents",
      featured: true,
      tags: ["declare", "sev1", "severity", "page"],
      body: `Click the red **Declare Incident** button (always in the sidebar) when something is wrong. You need the Responder or Admin role.

## What you fill in

- **Summary** — one line, plain language: *"Elevated error rates on checkout"*
- **Severity** — SEV0 (existential, all hands) to SEV4 (minor)
- **Affected service** — picks who gets paged and which runbooks surface
- **Visibility** — *Public* incidents appear on the status page; *Internal* ones never do

## What happens the moment you declare

1. You become **Incident Commander** (hand it over any time under Response roles)
2. Level 1 of the service's escalation policy is **paged instantly** by SMS, voice and email
3. An incident room opens with a live timeline, and runbooks for the service are surfaced

If you pick no service, the **default escalation policy** is paged. If there is none, the form warns you and you can page people by hand from the incident room.

> When in doubt, declare. A SEV4 that turns out to be nothing costs minutes; a real incident nobody declared costs hours.`,
      related: ["severity-levels", "incident-room", "escalation-policies"],
    },
    {
      id: "severity-levels",
      title: "Choosing a severity (SEV0–SEV4)",
      category: "incidents",
      tags: ["severity", "sev0", "sev1", "sev2", "triage"],
      body: `Severity decides who gets woken up and how:

- **SEV0** — existential, company-wide outage. Everything SEV1 does, plus the all-hands checklist: war room, executive notification, legal/regulatory check. Reserved for a human's judgment — alerts never auto-promote this far
- **SEV1** — critical outage, customers can't use the product. SMS **and** voice call, auto-postmortem on resolve
- **SEV2** — major degradation or a tier-1 service impaired. SMS + voice, auto-postmortem
- **SEV3** — partial or degraded functionality, workaround exists. Standard channels
- **SEV4** — minor issue, cosmetic, or precautionary. Standard channels

Severity can be changed later from the incident room, so pick your best guess and move on. Escalating a SEV3 to SEV1 mid-incident is normal, not a failure.`,
      related: ["declare-incident", "postmortem-basics"],
    },
    {
      id: "incident-room",
      title: "Working the incident room",
      category: "incidents",
      featured: true,
      tags: ["timeline", "status", "workflow", "notes"],
      body: `Every incident gets a dedicated room — the single place the response happens.

## Status stepper

Walk the incident through **Triage → Investigating → Identified → Monitoring → Resolved** with one click per step. Each change lands on the timeline with a timestamp.

## The live timeline

Every event is captured automatically: declaration, pages sent, acknowledgments, status changes, escalations, notes. Add your own notes for anything the system can't see — *"rolled back deploy 4c1f"*.

## Also in the room

- **Roles** — assign Commander, Comms, Ops, Scribe
- **Status updates** — publish to stakeholders and the public status page
- **Runbooks** for the affected service
- **Action items** — capture remediations as you spot them
- **Escalate** button — page the next level when you need more hands

Key timestamps (declared / acknowledged / mitigated / resolved) are tracked automatically and feed Analytics.`,
      related: ["response-roles", "status-updates", "escalation-policies"],
    },
    {
      id: "response-roles",
      title: "Response roles: Commander, Comms, Ops, Scribe",
      category: "incidents",
      tags: ["roles", "commander", "comms"],
      body: `Assign roles from the incident room so nobody wonders who's doing what:

- **Incident Commander** — owns the response, makes the calls, keeps everyone unblocked. Not necessarily the person typing the fix.
- **Comms Lead** — publishes status updates, shields responders from "any update?" pings
- **Ops Lead** — hands on keyboard, drives the technical investigation
- **Scribe** — keeps the timeline honest with notes as things happen

For small incidents one person may wear every hat. For a SEV1, fill Commander and Comms first — coordination and communication fail before technology does.`,
      related: ["incident-room", "status-updates"],
    },
    {
      id: "status-updates",
      title: "Publishing status updates",
      category: "incidents",
      tags: ["stakeholders", "status-page", "communication"],
      body: `Status updates go to stakeholders and (for public-facing incidents) the status page — from the **Updates** panel in the incident room.

## What a good update looks like

- What's impacted, in customer language
- What we know and what we're doing
- When the next update will come

*"Checkout errors for ~20% of users since 14:05 UTC. We've identified a bad deploy and are rolling back. Next update in 20 minutes."*

Cadence beats completeness: a short update every 20–30 minutes during a SEV1/SEV2 keeps everyone out of your incident room.`,
      related: ["incident-room", "status-page", "response-roles"],
    },
    {
      id: "resolving-incidents",
      title: "Resolving an incident (and what happens next)",
      category: "incidents",
      tags: ["resolve", "monitoring", "postmortem"],
      body: `Move to **Monitoring** once a fix is in and you're watching it hold, then **Resolved** when you're confident.

On resolve:

- The resolved timestamp locks in, completing the incident's analytics record
- **SEV0–SEV2 incidents auto-create a postmortem** in Draft, with the timeline already embedded
- Open action items stay live on the Remediations board — resolving the incident does not close its follow-ups

Resolved too early? Reopen by stepping the status back — the timeline records that too, blamelessly.`,
      related: ["postmortem-basics", "remediations-board"],
    },

    // ---------- On-call & escalation ----------
    {
      id: "oncall-overview",
      title: "How on-call works in Incidently",
      category: "oncall",
      featured: true,
      tags: ["rotation", "schedule", "shifts"],
      body: `The **On-Call** page shows every schedule, who is **on call now**, and who is up next.

## Rotations

A schedule is an ordered list of people taking turns. Each person is on call for one hand-off period (a day, a week…), then the next person takes over, and the list repeats forever. Nothing has to be filled in ahead of time, so coverage never "runs out".

Admins create and edit schedules with **New schedule** / **Edit schedule**: name, hand-off length, and the order of people.

## How paging finds a human

When an incident is declared, the affected service's **escalation policy** fires level 1. A level targets either a schedule (pages whoever is on call right now) or specific people.

If nobody acknowledges within the level's timeout, the next level fires automatically — see *Escalation policies & auto-escalation* for the mechanics.

If a schedule shows **Nobody is on call** in red, pages sent to it reach no one. Add people to its rotation or take an override.`,
      related: ["escalation-policies", "oncall-overrides", "notification-channels", "team-and-roles"],
    },
    {
      id: "escalation-policies",
      title: "Escalation policies & auto-escalation",
      category: "oncall",
      tags: ["escalation", "ack", "timeout", "paging"],
      body: `An escalation policy is a ladder of levels, each with an **ack timeout**.

## The ladder

1. Level 1 is paged the moment an incident is declared
2. No acknowledgment within the timeout → level 2 is paged automatically
3. …and so on. After the last level the policy can **start over** (set "Run through levels" to more than once)
4. If it runs out with nobody acknowledging, the timeline and Slack say so loudly — page someone by hand

A background job checks every 60 seconds, so auto-escalation happens even if every browser tab is closed. A level with nobody to page (empty schedule, deactivated person) is skipped rather than stalling.

**One acknowledgement stops the ladder.** Acknowledge fast, even before you start investigating — it tells the system a human owns it.

## Editing policies (admins)

On the On-Call page use **New policy** / **Edit policy** to set each level's targets and timeout. Assign a policy to a service on the Services page. The **Default policy** covers incidents with no service, and services with no policy of their own.

## Manual escalation and direct pages

Need more hands even though someone acked? **Escalate** in the incident room fires the next level immediately, and **Page someone…** in the Pages panel summons one specific person.`,
      related: ["oncall-overview", "incident-room", "notification-channels", "acknowledging-pages"],
    },
    {
      id: "oncall-overrides",
      title: "On-call overrides: taking someone's shift",
      category: "oncall",
      tags: ["override", "swap", "shift"],
      body: `Someone's sick, traveling, or you owe them one — use an **override** instead of editing the rotation.

On the On-Call page, click **Override** on a schedule and pick who covers and for how long. Paging follows the override shift for its duration, then the normal rotation resumes untouched. Use **End override** to hand back early.

Overrides are recorded in the audit log, so "who was actually on call at 03:00?" always has a true answer.`,
      related: ["oncall-overview"],
    },
    {
      id: "notification-channels",
      title: "How pages reach you (SMS, voice, email)",
      category: "oncall",
      tags: ["sms", "voice", "notifications", "twilio"],
      body: `Every page goes out on several channels at once, and severity changes the mix:

- **SEV0 / SEV1 / SEV2** — SMS **and** a voice call, plus email. Hard to sleep through, by design.
- **SEV3 / SEV4** — SMS and email

People with no mobile number on their profile can only be paged by email, so add yours under **Profile**.

## Live or simulated?

Each channel is live only when its provider is configured. Until then messages are recorded in the **Notifications** feed exactly as they would be sent, but nothing leaves the building. **Settings → System readiness** shows which channels are live.

## Going live

SMS and voice use Twilio:

\`\`\`
TWILIO_ACCOUNT_SID=...
TWILIO_AUTH_TOKEN=...
TWILIO_FROM_NUMBER=+1...
\`\`\`

Email uses any SMTP server:

\`\`\`
SMTP_URL=smtps://user:password@smtp.example.com:465
EMAIL_FROM="Incidently <incidents@yourcompany.com>"
\`\`\`

Set **APP_URL** too, so every page carries an acknowledge link.`,
      related: ["escalation-policies", "notifications-feed", "acknowledging-pages", "system-readiness"],
    },
    {
      id: "notifications-feed",
      title: "The Notifications feed",
      category: "oncall",
      tags: ["notifications", "audit", "simulation"],
      body: `The **Notifications** page is the delivery log: every SMS, voice call, email, and Slack message the system sent (or simulated), with recipient, channel, and the triggering incident.

Use it to:

- Verify a page actually went out during an incident review
- Debug "I never got paged" — failed deliveries show the provider's own error message in red
- Rehearse the paging pipeline without spending a cent (simulation mode)`,
      related: ["notification-channels"],
    },

    {
      id: "acknowledging-pages",
      title: "Acknowledging a page",
      category: "oncall",
      featured: true,
      tags: ["ack", "acknowledge", "page", "sms", "phone"],
      body: `When you are paged, acknowledge first and investigate second. One acknowledgement stops the escalation ladder and starts the clock on response time.

## Four ways to acknowledge

- **In the app** — a red *You are being paged* banner appears on every screen with an **Acknowledge** button
- **The link** in the SMS or email — opens a one-tap page that works from your lock screen, no sign-in needed
- **Reply ACK** to the text message
- **Press 1** when the phone call asks you to

The last two need the Twilio number's incoming webhook to be set up — see *System readiness* under Settings.

A teammate can also acknowledge for you from the incident room's **Pages** panel; the timeline records who did.`,
      related: ["notification-channels", "escalation-policies", "incident-room"],
    },
    {
      id: "signing-in",
      title: "Signing in and passwords",
      category: "admin",
      tags: ["login", "password", "sso", "google", "invite"],
      body: `Everything except the public status page requires signing in.

## Getting an account

An admin adds you on the **Team** page. You receive a one-time link (by email, or passed on by the admin) to set your password. If your organisation uses Google sign-in, just click **Continue with Google**.

## Forgot your password?

Use **Forgot your password?** on the sign-in screen if email is configured; otherwise ask an admin for a **Reset link** from the Team page. Links work once and expire.

## Staying safe

Change your password under **Profile** — doing so signs out your other devices. After several wrong passwords, sign-in for that account pauses for 15 minutes.`,
      related: ["team-and-roles", "your-profile"],
    },
    {
      id: "team-and-roles",
      title: "Team, roles and permissions",
      category: "admin",
      featured: true,
      tags: ["team", "users", "roles", "admin", "responder", "observer", "permissions"],
      body: `The **Team** page lists everyone who can sign in, how to reach them, and who is on call right now.

## Roles

- **Admin** — everything, including people, schedules, escalation policies, services and integrations
- **Responder** — declare and run incidents, acknowledge pages, take overrides, edit runbooks and postmortems
- **Observer** — read-only

## For admins

- **Add person** creates the account and gives you a one-time set-password link
- Change a role with the dropdown; **Deactivate** when someone leaves. Deactivated people cannot sign in and are never paged, but their history stays intact
- There must always be at least one active admin

Every change here is written to the **Audit log** in Settings.`,
      related: ["signing-in", "oncall-overview", "system-readiness"],
    },
    {
      id: "your-profile",
      title: "Your profile and contact details",
      category: "admin",
      tags: ["profile", "phone", "mobile", "timezone", "password"],
      body: `Open **Profile** from your name at the bottom of the sidebar.

- **Mobile number** — where SMS and voice pages go. Use international format, for example +13035550100. Without one you can only be paged by email
- **Time zone** — used when your schedule is shown to others
- **Password** — changing it signs out your other devices

Keep the number current: an on-call rotation is only as good as the phone it rings.`,
      related: ["notification-channels", "signing-in"],
    },
    {
      id: "system-readiness",
      title: "System readiness: is paging really live?",
      category: "admin",
      tags: ["readiness", "setup", "production", "twilio", "smtp", "slack", "audit"],
      body: `**Settings → System readiness** answers one question: if something breaks tonight, will the right person's phone ring?

It checks, live:

- SMS/voice, email and Slack providers — configured, or only simulated
- The public URL, which acknowledge links and invitations depend on
- Every service has an escalation policy (or a default exists)
- Every escalation level has someone to page, and every schedule has someone on call **right now**
- Responders have phone numbers

Red items mean pages will not reach people. Fix them before relying on Incidently for real incidents.

The same page holds the **Audit log**: who changed people, on-call configuration and integrations, and when.`,
      related: ["notification-channels", "team-and-roles", "escalation-policies"],
    },

    // ---------- Alerts & ingestion ----------
    {
      id: "alert-ingestion",
      title: "Ingesting alerts from your monitoring tools",
      category: "alerts",
      featured: true,
      tags: ["webhook", "grafana", "datadog", "cloudwatch", "ingest"],
      body: `Anything that can send JSON can feed Incidently — Grafana, Datadog, CloudWatch, cron jobs, you name it.

## The webhook

\`\`\`
POST /api/ingest
Authorization: Bearer <ingest token>
\`\`\`

\`\`\`json
{
  "title": "High p99 latency on payments-api",
  "severity": "critical",
  "service": "payments-api",
  "dedup_key": "payments-p99",
  "status": "firing"
}
\`\`\`

Tokens are created under **Settings → API keys**.

## Dedup

Repeat alerts with the same \`dedup_key\` bump a counter on the existing alert instead of flooding the feed. When the source sends \`"status": "resolved"\`, the alert auto-closes.

Try it with a **one-click test alert** from the Alerts page.`,
      related: ["promotion-rules", "alerts-feed", "api-keys"],
    },
    {
      id: "promotion-rules",
      title: "Promotion rules: alerts that declare themselves",
      category: "alerts",
      tags: ["promotion", "auto-declare", "tiers"],
      body: `Some alerts shouldn't wait for a human. Promotion rules turn qualifying alerts straight into incidents:

- **Critical alert on a tier-1 service** → SEV1 incident auto-declared, on-call paged — no human in the loop
- **Critical alert on a tier-2/3 service** → SEV2 incident auto-declared
- **Service already has an open incident** → the alert attaches to it instead of declaring a duplicate

Everything else lands in the Alerts feed for a human to triage. Service tiers are set in the **Services** catalog — tier your services deliberately, they decide what can wake people at 3am on its own.`,
      related: ["alert-ingestion", "alerts-feed", "services-catalog"],
    },
    {
      id: "alerts-feed",
      title: "Triaging the Alerts feed",
      category: "alerts",
      tags: ["triage", "ack", "promote"],
      body: `The **Alerts** page is the queue of everything ingested that didn't auto-promote.

For each alert you can:

- **Ack** — "seen it, I own it"
- **Resolve** — noise or already fixed
- **Promote** — turn it into a real incident, carrying its context along

Firing counts show how many times a deduped alert re-fired — a 47× counter is telling you something a single ping wouldn't.`,
      related: ["alert-ingestion", "promotion-rules", "declare-incident"],
    },

    // ---------- Postmortems & remediations ----------
    {
      id: "postmortem-basics",
      title: "Writing a blameless postmortem",
      category: "learning",
      featured: true,
      tags: ["postmortem", "blameless", "root-cause"],
      body: `SEV0–SEV2 incidents get a postmortem automatically on resolve; the incident timeline is embedded so nobody reconstructs history from memory.

## The guided template

- **Summary** and **customer impact**
- **Root cause** — the conditions, not the culprit
- **What went well / what went poorly** — about systems and process
- **Where we got lucky** — the near-misses that will not save you twice

## Blameless means blameless

Name systems, gaps, and decisions-with-context — never fault. *"The deploy pipeline allowed an untested config change"*, not *"Alex pushed a bad config."* People who fear postmortems stop declaring incidents, and then you fly blind.

## Review workflow

**Draft → In Review → Published.** Published postmortems are the team's institutional memory.`,
      related: ["resolving-incidents", "remediations-board"],
    },
    {
      id: "remediations-board",
      title: "Tracking remediations to done",
      category: "learning",
      tags: ["action-items", "kanban", "follow-up", "overdue"],
      body: `Action items captured during incidents and postmortems all land on the **Remediations** board — a kanban across every incident.

Each item carries an **owner**, a **priority**, and a **due date**. Overdue items are flagged so the fixes you promised in the postmortem don't quietly evaporate.

The board answers the question every incident review should end with: *did we actually do the things we said we'd do last time?*

Push any item to Jira with one click — see *Pushing action items to Jira* in the related articles.`,
      related: ["jira-integration", "postmortem-basics"],
    },
    {
      id: "jira-integration",
      title: "Pushing action items to Jira",
      category: "learning",
      tags: ["jira", "integration", "issues"],
      body: `Teams that live in Jira can push any action item there with one click — the created issue stays linked to the action item.

## Setup (Settings → Jira)

- **Site URL** — \`https://yourteam.atlassian.net\`
- **Email + API token** — from your Atlassian account
- **Project key** — where issues land

Use **Test connection** to verify before saving.

## Mock mode

No Jira site handy? Enable mock mode to get realistic issue keys without a real site — the full flow works for demos and trials.`,
      related: ["remediations-board"],
    },

    // ---------- Services, runbooks & status ----------
    {
      id: "services-catalog",
      title: "The service catalog and tiers",
      category: "platform",
      tags: ["services", "tiers", "catalog", "slo"],
      body: `**Services** is the catalog of everything you operate. Each service carries:

- A **tier** (1 = most critical) — drives promotion rules and paging aggressiveness
- An **escalation policy** — who gets paged when it breaks
- **Runbooks** — surfaced automatically in incident rooms
- **SLO tracking** — availability against target at a glance

Keep the catalog honest: a mis-tiered service either wakes people needlessly or lets a real outage idle in a queue.`,
      related: ["promotion-rules", "runbooks-guide", "maintenance-windows"],
    },
    {
      id: "runbooks-guide",
      title: "Writing runbooks that help at 3am",
      category: "platform",
      featured: true,
      tags: ["runbooks", "markdown", "procedures"],
      body: `Runbooks are markdown procedures attached to services, written with a live preview editor. When an incident is declared, runbooks for the affected service appear **in the incident room** — the 3am answer to "now what?".

## What makes a runbook good

- **Commands ready to paste**, with placeholders clearly marked
- **Decision points, not essays** — "if X, do Y; otherwise Z"
- **Verification steps** — how do you know the fix worked?
- **Escalation guidance** — when to stop and page a specialist

\`\`\`markdown
## Elevated error rates
1. Check the deploy log: \`deployctl history payments-api\`
2. Last deploy < 1h ago? → roll back: \`deployctl rollback payments-api\`
3. Errors persist after rollback → page the DB on-call (Escalate button)
\`\`\`

Stale runbooks are worse than none — after every incident where one fell short, fixing it is a remediation.`,
      related: ["incident-room", "services-catalog", "remediations-board"],
    },
    {
      id: "maintenance-windows",
      title: "Maintenance windows",
      category: "platform",
      tags: ["maintenance", "planned", "downtime"],
      body: `Planned work shouldn't page anyone or scare customers. Schedule a maintenance window on a service (from the **Services** page) and during it:

- The status page shows **planned maintenance** instead of an outage
- Expected blips don't trigger the full incident machinery

Schedule windows ahead of time so stakeholders see them coming, and keep the scope tight — a window is not a license to ignore real alerts on other services.`,
      related: ["services-catalog", "status-page"],
    },
    {
      id: "status-page",
      title: "The public status page",
      category: "platform",
      tags: ["status", "public", "customers"],
      body: `The **Status Page** is the customer-facing view: current state per service, active incidents with published updates, and planned maintenance. It needs no sign-in — anyone with the link can open it.

It shows only what you publish. Internal notes and the incident room stay private, and an incident marked **Internal** never appears at all. Change an incident's visibility with **Edit details** in its room.

During an incident, the status page is your deflector shield: one good published update prevents a hundred support tickets.`,
      related: ["status-updates", "maintenance-windows"],
    },
    {
      id: "analytics-guide",
      title: "Analytics: MTTA, MTTR, and trends",
      category: "platform",
      tags: ["analytics", "mtta", "mttr", "metrics"],
      body: `Analytics turns the timestamps every incident records (declared / acknowledged / mitigated / resolved) into the numbers reviews ask for:

- **MTTA** — mean time to acknowledge: how fast a human owns the page
- **MTTR** — mean time to resolve: how fast service is restored
- Incident **volume and severity mix** over time, per service

Watch trends, not single points — one gnarly SEV1 skews a month. A climbing MTTA is an on-call health problem; a climbing MTTR is usually a runbook and tooling problem.`,
      related: ["resolving-incidents", "runbooks-guide"],
    },

    // ---------- Settings & integrations ----------
    {
      id: "api-keys",
      title: "API keys for alert ingestion",
      category: "admin",
      tags: ["api-keys", "tokens", "security"],
      body: `The ingest webhook is token-secured. Manage tokens under **Settings → API keys**:

- Create a **separate key per source** (Grafana, Datadog, cron) so you can revoke one without breaking the rest
- Revoke immediately if a key leaks — creation and revocation take effect instantly

Send the key as a bearer token:

\`\`\`
Authorization: Bearer <your key>
\`\`\``,
      related: ["alert-ingestion"],
    },
    {
      id: "outbound-webhooks",
      title: "Outbound webhooks",
      category: "admin",
      tags: ["webhooks", "integrations", "events"],
      body: `Push Incidently events to other systems — chat bots, dashboards, data warehouses. Configure destinations under **Settings → Webhooks**: each receives a signed JSON POST when subscribed events fire (incident declared, acknowledged, status or severity changed, resolved, update published).

A failed delivery is retried automatically after 1, 5 and 30 minutes, and you can redeliver any attempt by hand. In production, destinations on private or loopback addresses are refused.

Point one at a request bin first to see the exact payload shapes before wiring up a consumer.`,
      related: ["api-keys", "jira-integration"],
    },
  ],
};
