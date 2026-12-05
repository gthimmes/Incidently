// Server-side background ticker.
//
// Every 60s: sweep escalations (unacknowledged pages past their level's delay
// fire the next level of the policy) and retry failed webhook deliveries.
// Every 10 min: pull Jira issue statuses back onto linked action items.
// Hourly: prune expired sessions and old delivery logs.
//
// Runs inside the Next.js server process, so the app must run as a single
// long-lived instance (`next start` / the Docker image) — not on a
// serverless platform, where no process stays alive to tick.

const TICK_MS = 60_000;
const HOUSEKEEPING_EVERY = 60; // ticks
const JIRA_SYNC_EVERY = 10; // ticks

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const g = globalThis as unknown as { __incidently_ticker?: boolean; __incidently_last_tick?: number };
  if (g.__incidently_ticker) return; // dev hot-reload guard
  g.__incidently_ticker = true;

  const { prisma } = await import("./lib/db");
  const { sweepEscalations } = await import("./lib/escalation");
  const { retryFailedDeliveries } = await import("./lib/webhooks");
  const { housekeeping, startupWarnings } = await import("./lib/ops");
  const { syncJiraLinks } = await import("./lib/jira");

  // WAL lets readers proceed while a write is in flight; busy_timeout makes
  // concurrent writers wait briefly instead of failing.
  try {
    await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL");
    await prisma.$queryRawUnsafe("PRAGMA busy_timeout = 5000");
  } catch (err) {
    console.error("[incidently] could not set SQLite pragmas:", err);
  }

  for (const warning of await startupWarnings()) console.warn(`[incidently] WARNING: ${warning}`);

  let ticks = 0;
  let running = false;
  const tick = async () => {
    if (running) return; // never overlap a slow sweep
    running = true;
    try {
      const result = await sweepEscalations();
      if (result.escalated > 0) {
        console.log(`[incidently] escalation sweep: ${result.escalated} incident(s) escalated`);
      }
      // the health check watches this: it means "escalation is still running"
      g.__incidently_last_tick = Date.now();
    } catch (err) {
      console.error("[incidently] escalation sweep failed:", err);
    }
    // secondary jobs must never stop the escalation sweep above from running
    try {
      await retryFailedDeliveries();
      if (ticks % JIRA_SYNC_EVERY === 0) await syncJiraLinks();
      if (ticks % HOUSEKEEPING_EVERY === 0) await housekeeping();
    } catch (err) {
      console.error("[incidently] background maintenance failed:", err);
    } finally {
      ticks += 1;
      running = false;
    }
  };

  setInterval(tick, TICK_MS);
  void tick();

  console.log("[incidently] background ticker started (60s interval)");
}
