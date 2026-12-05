import { prisma } from "@/lib/db";
import DeclareForm from "./DeclareForm";
import { getDefaultPolicyId } from "@/lib/escalation";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function DeclarePage() {
  await requireUser("responder");
  const [services, defaultPolicy] = await Promise.all([
    prisma.service.findMany({ orderBy: [{ tier: "asc" }, { name: "asc" }] }),
    getDefaultPolicyId(),
  ]);
  return (
    <div className="max-w-2xl mx-auto animate-in">
      <h1 className="text-2xl font-bold tracking-tight mb-1">Declare an incident</h1>
      <p className="text-dim text-sm mb-6">
        Declaring pages the on-call responder immediately and starts the incident timeline.
      </p>
      <DeclareForm
        services={services.map((s) => ({ id: s.id, name: s.name, tier: s.tier }))}
        hasDefaultPolicy={Boolean(defaultPolicy)}
      />
    </div>
  );
}
