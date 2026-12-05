import { prisma } from "@/lib/db";
import { whoIsOnCall } from "@/lib/escalation";
import { route, readJson, badRequest } from "@/lib/api";
import { audit } from "@/lib/audit";

// Take an on-call override: creates a shift for the chosen user starting
// now. Explicit shifts beat the computed rotation, which resumes
// automatically when the override ends.
export const POST = route<{ id: string }>("responder", async ({ req, params, user }) => {
  const body = await readJson(req);
  if (!body.userId || !body.hours) throw badRequest("userId and hours required");
  const hours = Math.min(Math.max(Math.round(Number(body.hours)) || 1, 1), 24 * 14);
  const schedule = await prisma.schedule.findUniqueOrThrow({ where: { id: params.id } });
  const target = await prisma.user.findUniqueOrThrow({ where: { id: String(body.userId) } });
  if (!target.active) throw badRequest(`${target.name} is deactivated`);
  const previous = await whoIsOnCall(params.id);

  const shift = await prisma.shift.create({
    data: {
      scheduleId: params.id,
      userId: target.id,
      startsAt: new Date(),
      endsAt: new Date(Date.now() + hours * 3600_000),
    },
  });
  await audit(user, "oncall.override", schedule.name, `${target.name} for ${hours}h`);

  return {
    shift,
    message: `${target.name} is now on call${previous && previous.id !== target.id ? ` (overriding ${previous.name})` : ""} for ${hours}h`,
  };
});
