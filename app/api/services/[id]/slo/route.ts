import { prisma } from "@/lib/db";
import { route, readJson, badRequest, notFound } from "@/lib/api";

export const PUT = route<{ id: string }>("admin", async ({ req, params }) => {
  const body = await readJson(req);
  const targetPct = Number(body.targetPct);
  const windowDays = Number(body.windowDays ?? 30);
  if (!Number.isFinite(targetPct) || targetPct <= 0 || targetPct >= 100) {
    throw badRequest("targetPct must be between 0 and 100");
  }
  if (!Number.isInteger(windowDays) || windowDays < 1 || windowDays > 365) {
    throw badRequest("windowDays must be between 1 and 365");
  }
  const service = await prisma.service.findUnique({ where: { id: params.id } });
  if (!service) throw notFound("unknown service");

  return prisma.slo.upsert({
    where: { serviceId: params.id },
    create: { serviceId: params.id, targetPct, windowDays },
    update: { targetPct, windowDays },
  });
});
