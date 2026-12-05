import { prisma } from "@/lib/db";
import { getIngestToken } from "@/lib/alerts";
import AlertsFeed from "./AlertsFeed";
import { requireUser } from "@/lib/auth";
import { roleAtLeast } from "@/lib/auth-core";
import { appUrl, demoToolsEnabled } from "@/lib/config";

export const dynamic = "force-dynamic";

export default async function AlertsPage() {
  const me = await requireUser();
  const [alerts, token] = await Promise.all([
    prisma.alert.findMany({
      include: { service: true, incident: true },
      orderBy: [{ status: "asc" }, { lastSeenAt: "desc" }],
      take: 100,
    }),
    getIngestToken(),
  ]);

  return (
    <AlertsFeed
      token={me.role === "admin" ? token : ""}
      origin={appUrl() ?? ""}
      demoTools={demoToolsEnabled()}
      canAct={roleAtLeast(me.role, "responder")}
      alerts={alerts.map((a) => ({
        id: a.id,
        title: a.title,
        description: a.description,
        severity: a.severity,
        status: a.status,
        source: a.source,
        count: a.count,
        lastSeenAt: a.lastSeenAt.toISOString(),
        service: a.service ? { name: a.service.name, tier: a.service.tier } : null,
        incident: a.incident ? { id: a.incident.id, number: a.incident.number } : null,
      }))}
    />
  );
}
