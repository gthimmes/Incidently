import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

// Liveness/readiness probe for load balancers and uptime monitors.
// Reports whether the database answers and whether the escalation ticker
// has run recently (a stalled ticker means unacknowledged pages stop escalating).
export async function GET() {
  const g = globalThis as unknown as { __incidently_last_tick?: number };
  const lastTick = g.__incidently_last_tick ?? null;
  const tickerOk = lastTick !== null && Date.now() - lastTick < 5 * 60_000;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    return NextResponse.json({ status: "error", database: "unreachable" }, { status: 503 });
  }
  return NextResponse.json(
    {
      status: tickerOk ? "ok" : "degraded",
      database: "ok",
      escalation_ticker: tickerOk ? "ok" : lastTick === null ? "not started" : "stalled",
      last_tick: lastTick ? new Date(lastTick).toISOString() : null,
    },
    { status: tickerOk || lastTick === null ? 200 : 503 },
  );
}
