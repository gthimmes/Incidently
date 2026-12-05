import { prisma } from "@/lib/db";
import { getDefaultPolicyId, rotationSlots, whoIsOnCall } from "@/lib/escalation";
import { Avatar } from "@/components/ui";
import LocalTime from "@/components/LocalTime";
import OverrideButton from "./OverrideButton";
import EndOverrideButton from "./EndOverrideButton";
import ScheduleEditor from "./ScheduleEditor";
import PolicyEditor from "./PolicyEditor";
import DefaultPolicySelect from "./DefaultPolicySelect";
import { requireUser } from "@/lib/auth";
import { roleAtLeast } from "@/lib/auth-core";

export const dynamic = "force-dynamic";

export default async function OnCallPage() {
  const me = await requireUser();
  const isAdmin = me.role === "admin";
  const canOverride = roleAtLeast(me.role, "responder");
  const now = new Date();

  const [users, schedules, policies, defaultPolicyId] = await Promise.all([
    prisma.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.schedule.findMany({
      orderBy: { name: "asc" },
      include: {
        members: { include: { user: true }, orderBy: { position: "asc" } },
        shifts: { where: { endsAt: { gt: now } }, include: { user: true }, orderBy: { startsAt: "asc" } },
      },
    }),
    prisma.escalationPolicy.findMany({
      orderBy: { name: "asc" },
      include: {
        levels: {
          orderBy: { levelNumber: "asc" },
          include: { targets: { include: { user: true, schedule: true } } },
        },
        services: true,
      },
    }),
    getDefaultPolicyId(),
  ]);

  const onCall = new Map<string, Awaited<ReturnType<typeof whoIsOnCall>>>();
  for (const s of schedules) onCall.set(s.id, await whoIsOnCall(s.id));

  const scheduleOptions = schedules.map((s) => ({ id: s.id, name: s.name }));

  return (
    <div className="space-y-8 animate-in">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">On-Call</h1>
        <p className="text-dim text-sm mt-0.5">Rotations, coverage, and escalation paths.</p>
      </header>

      {/* schedules */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-dim uppercase tracking-wide">Schedules</h2>
          {isAdmin && <ScheduleEditor users={users} />}
        </div>
        {schedules.length === 0 && (
          <div className="card p-8 text-center text-dim text-sm">
            No schedules yet. {isAdmin ? "Create one to define who is on call." : "Ask an admin to create one."}
          </div>
        )}
        <div className="grid grid-cols-2 gap-5">
          {schedules.map((schedule) => {
            const current = onCall.get(schedule.id) ?? null;
            const activeOverride = schedule.shifts.find((sh) => sh.startsAt <= now && sh.endsAt > now && sh.user.active);
            const upcomingOverrides = schedule.shifts.filter((sh) => sh.startsAt > now);
            const slots = rotationSlots(schedule, schedule.members, now, 5);
            return (
              <div key={schedule.id} className="card p-5">
                <div className="flex items-center justify-between mb-1">
                  <h3 className="font-semibold">{schedule.name}</h3>
                  <span className="text-xs text-dim">{schedule.rotationDays}-day rotation</span>
                </div>
                <p className="text-dim text-sm mb-4">{schedule.description}</p>

                {current ? (
                  <div className="flex items-center gap-3 rounded-lg bg-elevated border border-line p-3 mb-4">
                    <div className="relative">
                      <Avatar name={current.name} color={current.avatarColor} size={36} />
                      <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-green-500 border-2 border-panel" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm">{current.name}</p>
                      <p className="text-xs text-green-400">On call now</p>
                      {activeOverride && (
                        <p className="text-[11px] text-dim mt-0.5">
                          Override until <LocalTime date={activeOverride.endsAt} />
                        </p>
                      )}
                    </div>
                    {canOverride && (
                      <div className="flex flex-col items-end gap-1.5">
                        <OverrideButton scheduleId={schedule.id} users={users} />
                        {activeOverride && <EndOverrideButton shiftId={activeOverride.id} />}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg border border-red-500/50 bg-red-500/10 p-3 mb-4 flex items-center gap-3">
                    <p className="text-sm text-red-300 flex-1">
                      Nobody is on call. Pages sent to this schedule reach no one.
                    </p>
                    {canOverride && <OverrideButton scheduleId={schedule.id} users={users} />}
                  </div>
                )}

                {/* rotation, computed from member order */}
                <div className="space-y-1.5">
                  {slots.map((slot, i) => {
                    const active = slot.startsAt <= now && slot.endsAt > now;
                    return (
                      <div
                        key={slot.startsAt.toISOString()}
                        className={`flex items-center gap-2.5 text-sm rounded-md px-2.5 py-1.5 ${
                          active ? "bg-accent/10 border border-accent/40" : ""
                        } ${slot.member.user.active ? "" : "opacity-40 line-through"}`}
                      >
                        <Avatar name={slot.member.user.name} color={slot.member.user.avatarColor} size={20} />
                        <span className={active ? "font-medium" : ""}>{slot.member.user.name}</span>
                        <span className="text-xs text-dim ml-auto font-mono">
                          {i === 0 ? "until " : ""}
                          <LocalTime date={i === 0 ? slot.endsAt : slot.startsAt} format="date" />
                          {i === 0 ? "" : " →"}
                        </span>
                      </div>
                    );
                  })}
                  {slots.length === 0 && (
                    <p className="text-xs text-dim">No rotation members. {isAdmin ? "Edit the schedule to add people." : ""}</p>
                  )}
                </div>

                {upcomingOverrides.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-line space-y-1">
                    <p className="text-[11px] text-dim uppercase tracking-wide">Scheduled overrides</p>
                    {upcomingOverrides.map((sh) => (
                      <p key={sh.id} className="text-xs text-dim flex items-center gap-2">
                        {sh.user.name} · <LocalTime date={sh.startsAt} /> → <LocalTime date={sh.endsAt} />
                        {canOverride && <EndOverrideButton shiftId={sh.id} label="Remove" />}
                      </p>
                    ))}
                  </div>
                )}

                {isAdmin && (
                  <div className="mt-4 pt-3 border-t border-line">
                    <ScheduleEditor
                      users={users}
                      schedule={{
                        id: schedule.id,
                        name: schedule.name,
                        description: schedule.description ?? "",
                        rotationDays: schedule.rotationDays,
                        memberIds: schedule.members.map((m) => m.userId),
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* escalation policies */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h2 className="text-sm font-semibold text-dim uppercase tracking-wide">Escalation policies</h2>
          <div className="flex items-center gap-3">
            <DefaultPolicySelect
              policies={policies.map((p) => ({ id: p.id, name: p.name }))}
              value={defaultPolicyId ?? ""}
              disabled={!isAdmin}
            />
            {isAdmin && <PolicyEditor users={users} schedules={scheduleOptions} />}
          </div>
        </div>
        {policies.length === 0 && (
          <div className="card p-8 text-center text-dim text-sm">
            No escalation policies yet — declaring an incident will page nobody.
          </div>
        )}
        {policies.map((policy) => (
          <div key={policy.id} className="card p-5">
            <div className="flex items-center justify-between mb-1 gap-3">
              <h3 className="font-semibold flex items-center gap-2">
                {policy.name}
                {policy.id === defaultPolicyId && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-accent/15 text-accent font-medium">default</span>
                )}
              </h3>
              <span className="text-xs text-dim text-right">
                Covers: {policy.services.map((s) => s.name).join(", ") || "no services"}
                {policy.repeatCount > 1 && ` · repeats ${policy.repeatCount}× before giving up`}
              </span>
            </div>
            <p className="text-dim text-sm mb-5">{policy.description}</p>

            <div className="flex items-stretch gap-0 flex-wrap">
              {policy.levels.map((level, i) => (
                <div key={level.id} className="flex items-center">
                  {i > 0 && (
                    <div className="flex flex-col items-center px-3">
                      <span className="text-[10px] text-dim whitespace-nowrap mb-1">
                        after {policy.levels[i - 1].delayMinutes}m unacked
                      </span>
                      <svg viewBox="0 0 24 24" className="w-5 h-5 text-dim" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M5 12h14m-6-6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </div>
                  )}
                  <div className="rounded-lg border border-line bg-elevated p-3.5 min-w-44">
                    <p className="text-xs font-bold text-accent mb-2">LEVEL {level.levelNumber}</p>
                    {level.targets.map((t) => (
                      <div key={t.id} className="flex items-center gap-2 text-sm py-0.5">
                        {t.user ? (
                          <>
                            <Avatar name={t.user.name} color={t.user.avatarColor} size={20} />
                            <span className={t.user.active ? "" : "line-through opacity-50"}>{t.user.name}</span>
                          </>
                        ) : t.schedule ? (
                          <>
                            <span className="w-5 h-5 rounded-full bg-accent/20 text-accent flex items-center justify-center text-[10px]">⟳</span>
                            <span>{t.schedule.name}</span>
                          </>
                        ) : null}
                      </div>
                    ))}
                    {level.targets.length === 0 && <p className="text-xs text-red-400">Nobody to page</p>}
                  </div>
                </div>
              ))}
            </div>

            {isAdmin && (
              <div className="mt-4 pt-3 border-t border-line">
                <PolicyEditor
                  users={users}
                  schedules={scheduleOptions}
                  policy={{
                    id: policy.id,
                    name: policy.name,
                    description: policy.description ?? "",
                    repeatCount: policy.repeatCount,
                    levels: policy.levels.map((l) => ({
                      delayMinutes: l.delayMinutes,
                      targets: l.targets.map((t) => (t.userId ? `user:${t.userId}` : `schedule:${t.scheduleId}`)),
                    })),
                  }}
                />
              </div>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
