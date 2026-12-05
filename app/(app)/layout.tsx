import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { roleAtLeast } from "@/lib/auth-core";
import Sidebar from "@/components/Sidebar";
import CommandPalette from "@/components/CommandPalette";
import HelpWidget from "@/components/HelpWidget";
import AutoRefresh from "@/components/AutoRefresh";
import PagingBanner from "@/components/PagingBanner";

export const dynamic = "force-dynamic";

// Shell for everything behind sign-in.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  // pages waiting on this person, shown on every screen until acknowledged
  const myPages = await prisma.page.findMany({
    where: { userId: user.id, status: "pending", incident: { status: { not: "resolved" } } },
    include: { incident: { select: { id: true, number: true, title: true, severity: true } } },
    orderBy: { sentAt: "desc" },
  });

  return (
    <div className="flex min-h-screen">
      <Sidebar user={{ name: user.name, role: user.role, avatarColor: user.avatarColor }} />
      <main className="flex-1 min-w-0 px-8 py-6 max-w-[1400px]">
        <PagingBanner
          pages={myPages.map((p) => ({
            id: p.id,
            incidentId: p.incident.id,
            number: p.incident.number,
            title: p.incident.title,
            severity: p.incident.severity,
          }))}
        />
        {!roleAtLeast(user.role, "responder") && (
          <p className="mb-4 rounded-lg border border-line bg-elevated px-3 py-2 text-xs text-dim">
            You have read-only access. Ask an admin for the Responder role to declare and run incidents.
          </p>
        )}
        {children}
      </main>
      <CommandPalette />
      <HelpWidget />
      <AutoRefresh seconds={15} />
    </div>
  );
}
