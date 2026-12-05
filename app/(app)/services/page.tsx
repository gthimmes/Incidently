import Link from "next/link";
import { prisma } from "@/lib/db";
import { upcomingWindows } from "@/lib/maintenance";
import { sloStatusForServices } from "@/lib/slo";
import { ServiceStatusBadge } from "@/components/ui";
import MaintenancePanel from "./MaintenancePanel";
import SloBar from "./SloBar";
import { requireUser } from "@/lib/auth";
import { roleAtLeast } from "@/lib/auth-core";
import ServiceEditor from "./ServiceEditor";

export const dynamic = "force-dynamic";

const TIER_LABELS: Record<number, { label: string; color: string }> = {
  1: { label: "Tier 1 · Critical", color: "#ef4444" },
  2: { label: "Tier 2 · Important", color: "#eab308" },
  3: { label: "Tier 3 · Supporting", color: "#64748b" },
};

export default async function ServicesPage() {
  const me = await requireUser();
  const isAdmin = me.role === "admin";
  const canEdit = roleAtLeast(me.role, "responder");
  const services = await prisma.service.findMany({
    include: {
      escalationPolicy: true,
      incidents: { where: { status: { not: "resolved" } } },
      _count: { select: { incidents: true } },
    },
    orderBy: [{ tier: "asc" }, { name: "asc" }],
  });
  const windows = await upcomingWindows();
  const policies = await prisma.escalationPolicy.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  const slos = await sloStatusForServices(services.map((s) => s.id));
  const now = Date.now();

  return (
    <div className="space-y-5 animate-in">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Services</h1>
          <p className="text-dim text-sm mt-0.5">
            The service catalog — each service maps to an escalation policy so declaring an incident pages the right team instantly.
          </p>
        </div>
        {isAdmin && <ServiceEditor policies={policies} />}
      </header>

      {services.length === 0 && (
        <div className="card p-8 text-center text-dim text-sm">
          No services yet. {isAdmin ? "Add the systems your team is responsible for." : "Ask an admin to add them."}
        </div>
      )}

      {canEdit && services.length > 0 && <MaintenancePanel
        services={services.map((s) => ({ id: s.id, name: s.name }))}
        windows={windows.map((w) => ({
          id: w.id,
          title: w.title,
          startsAt: w.startsAt.toISOString(),
          endsAt: w.endsAt.toISOString(),
          serviceName: w.service.name,
          active: w.startsAt.getTime() <= now && w.endsAt.getTime() > now,
        }))}
      />}

      <div className="grid grid-cols-2 gap-5">
        {services.map((s) => {
          const tier = TIER_LABELS[s.tier] ?? TIER_LABELS[3];
          return (
            <div key={s.id} className="card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-lg">{s.name}</h2>
                <ServiceStatusBadge status={s.status} />
              </div>
              <p className="text-dim text-sm">{s.description}</p>
              <div className="flex items-center gap-3 text-xs flex-wrap">
                <span
                  className="px-2 py-0.5 rounded-full font-medium"
                  style={{ background: `${tier.color}15`, color: tier.color }}
                >
                  {tier.label}
                </span>
                {s.escalationPolicy ? (
                  <span className="text-dim">
                    Escalation: <Link href="/oncall" className="text-accent hover:underline">{s.escalationPolicy.name}</Link>
                  </span>
                ) : (
                  <span className="text-yellow-400">No escalation policy — the default applies</span>
                )}
                {s.ownerTeam && <span className="text-dim">Owner: {s.ownerTeam}</span>}
                <span className="text-dim font-mono">{s.slug}</span>
              </div>
              <div className="flex items-center gap-4 text-sm pt-1 border-t border-line">
                <span className={s.incidents.length ? "text-red-400 font-medium" : "text-dim"}>
                  {s.incidents.length} active incident{s.incidents.length === 1 ? "" : "s"}
                </span>
                <span className="text-dim">{s._count.incidents} all-time</span>
                {s.incidents.length > 0 && (
                  <Link href={`/incidents/${s.incidents[0].id}`} className="text-accent hover:underline ml-auto text-xs">
                    View active →
                  </Link>
                )}
              </div>
              <SloBar
                canEdit={isAdmin}
                serviceId={s.id}
                slo={
                  slos.get(s.id)
                    ? {
                        targetPct: slos.get(s.id)!.targetPct,
                        windowDays: slos.get(s.id)!.windowDays,
                        burnPct: slos.get(s.id)!.burnPct,
                        burnedMinutes: slos.get(s.id)!.burnedMinutes,
                        budgetMinutes: slos.get(s.id)!.budgetMinutes,
                        remainingMinutes: slos.get(s.id)!.remainingMinutes,
                      }
                    : null
                }
              />
              {isAdmin && (
                <div className="pt-3 border-t border-line">
                  <ServiceEditor
                    policies={policies}
                    service={{
                      id: s.id,
                      name: s.name,
                      slug: s.slug,
                      description: s.description ?? "",
                      ownerTeam: s.ownerTeam ?? "",
                      tier: s.tier,
                      escalationPolicyId: s.escalationPolicyId ?? "",
                    }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
