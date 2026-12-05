import { prisma } from "@/lib/db";
import { route, readJson, badRequest } from "@/lib/api";

export const PATCH = route<{ id: string }>("responder", async ({ req, params }) => {
  const body = await readJson(req);
  if (body.action !== "cancel") throw badRequest("only { action: 'cancel' } is supported");
  return prisma.maintenanceWindow.update({ where: { id: params.id }, data: { cancelled: true } });
});
