import { prisma } from "@/lib/db";
import { route, readJson, badRequest } from "@/lib/api";
import { parseService } from "@/lib/catalog";
import { audit } from "@/lib/audit";

export const PATCH = route<{ id: string }>("admin", async ({ req, params, user }) => {
  await prisma.service.findUniqueOrThrow({ where: { id: params.id } });
  const data = await parseService(await readJson(req), params.id);
  if (Object.keys(data).length === 0) throw badRequest("nothing to update");
  const service = await prisma.service.update({ where: { id: params.id }, data });
  await audit(user, "service.updated", service.name, Object.keys(data).join(", "));
  return service;
});

export const DELETE = route<{ id: string }>("admin", async ({ params, user }) => {
  const service = await prisma.service.findUniqueOrThrow({
    where: { id: params.id },
    include: { _count: { select: { incidents: true, alerts: true } } },
  });
  if (service._count.incidents > 0) {
    throw badRequest(
      `${service.name} has ${service._count.incidents} incident(s) in its history and cannot be deleted. Rename it instead.`,
    );
  }
  await prisma.alert.updateMany({ where: { serviceId: service.id }, data: { serviceId: null } });
  await prisma.runbook.updateMany({ where: { serviceId: service.id }, data: { serviceId: null } });
  await prisma.service.delete({ where: { id: service.id } });
  await audit(user, "service.deleted", service.name);
  return { ok: true };
});
