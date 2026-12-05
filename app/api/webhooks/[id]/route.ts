import { prisma } from "@/lib/db";
import { route, readJson, badRequest } from "@/lib/api";
import { audit } from "@/lib/audit";

export const PATCH = route<{ id: string }>("admin", async ({ req, params, user }) => {
  const body = await readJson(req);
  if (typeof body.active !== "boolean") throw badRequest("active (boolean) required");
  const sub = await prisma.webhookSubscription.update({ where: { id: params.id }, data: { active: body.active } });
  await audit(user, body.active ? "webhook.resumed" : "webhook.paused", sub.name);
  const safe: Partial<typeof sub> = { ...sub };
  delete safe.secret;
  return safe;
});

export const DELETE = route<{ id: string }>("admin", async ({ params, user }) => {
  const sub = await prisma.webhookSubscription.delete({ where: { id: params.id } });
  await audit(user, "webhook.deleted", sub.name);
  return { ok: true };
});
