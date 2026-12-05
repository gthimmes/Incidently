import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/auth-core";
import { whoIsOnCall } from "@/lib/escalation";
import { smtpConfigured } from "@/lib/notify";
import { appUrl } from "@/lib/config";
import TeamPanel from "./TeamPanel";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const me = await requireUser();
  const [users, schedules] = await Promise.all([
    // the hash is read only to derive "has a password"; it is not passed to the browser
    prisma.user.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }], omit: { passwordHash: false } }),
    prisma.schedule.findMany({ select: { id: true, name: true } }),
  ]);
  const onCall = new Map<string, string[]>();
  for (const s of schedules) {
    const u = await whoIsOnCall(s.id);
    if (u) onCall.set(u.id, [...(onCall.get(u.id) ?? []), s.name]);
  }

  return (
    <div className="space-y-5 animate-in max-w-5xl">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">Team</h1>
        <p className="text-dim text-sm mt-0.5">
          Everyone who can sign in, how to reach them, and what they are allowed to do.
        </p>
      </header>
      <TeamPanel
        isAdmin={me.role === "admin"}
        meId={me.id}
        emailLive={smtpConfigured() && Boolean(appUrl())}
        origin={appUrl() ?? ""}
        roles={Object.entries(ROLE_LABELS).map(([key, v]) => ({ key, ...v }))}
        users={users.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          phone: u.phone,
          role: u.role,
          active: u.active,
          avatarColor: u.avatarColor,
          timezone: u.timezone,
          canSignIn: Boolean(u.passwordHash),
          lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
          onCallFor: onCall.get(u.id) ?? [],
        }))}
      />
    </div>
  );
}
