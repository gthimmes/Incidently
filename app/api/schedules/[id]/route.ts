import { prisma } from "@/lib/db";
import { route, readJson, badRequest } from "@/lib/api";
import { parseSchedule } from "@/lib/catalog";
import { audit } from "@/lib/audit";

// Replace a schedule's settings and rotation order.
export const PUT = route<{ id: string }>("admin", async ({ req, params, user }) => {
  await prisma.schedule.findUniqueOrThrow({ where: { id: params.id } });
  const input = await parseSchedule(await readJson(req));
  const [, , schedule] = await prisma.$transaction([
    prisma.scheduleMember.deleteMany({ where: { scheduleId: params.id } }),
    prisma.scheduleMember.createMany({
      data: input.memberIds.map((userId, position) => ({ scheduleId: params.id, userId, position })),
    }),
    prisma.schedule.update({
      where: { id: params.id },
      data: {
        name: input.name,
        description: input.description,
        rotationDays: input.rotationDays,
        ...(input.rotationStart ? { rotationStart: input.rotationStart } : {}),
      },
    }),
  ]);
  await audit(user, "schedule.updated", schedule.name, `${input.memberIds.length} member(s), ${input.rotationDays}-day rotation`);
  return schedule;
});

export const DELETE = route<{ id: string }>("admin", async ({ params, user }) => {
  const schedule = await prisma.schedule.findUniqueOrThrow({
    where: { id: params.id },
    include: { escalationTargets: { include: { level: { include: { policy: true } } } } },
  });
  if (schedule.escalationTargets.length > 0) {
    const policies = [...new Set(schedule.escalationTargets.map((t) => t.level.policy.name))];
    throw badRequest(`${schedule.name} is still used by: ${policies.join(", ")}. Remove it from those policies first.`);
  }
  await prisma.schedule.delete({ where: { id: schedule.id } });
  await audit(user, "schedule.deleted", schedule.name);
  return { ok: true };
});
