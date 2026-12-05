import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { audit } from "@/lib/audit";

// End an override early (or remove a future one): the rotation takes over again.
export const DELETE = route<{ id: string }>("responder", async ({ params, user }) => {
  const shift = await prisma.shift.findUniqueOrThrow({
    where: { id: params.id },
    include: { user: true, schedule: true },
  });
  const now = new Date();
  if (shift.startsAt <= now && shift.endsAt > now) {
    await prisma.shift.update({ where: { id: shift.id }, data: { endsAt: now } });
  } else if (shift.startsAt > now) {
    await prisma.shift.delete({ where: { id: shift.id } });
  }
  await audit(user, "oncall.override_ended", shift.schedule.name, shift.user.name);
  return { ok: true };
});
