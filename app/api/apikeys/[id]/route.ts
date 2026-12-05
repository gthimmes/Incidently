import { prisma } from "@/lib/db";
import { route, readJson, badRequest } from "@/lib/api";
import { audit } from "@/lib/audit";

export const PATCH = route<{ id: string }>("admin", async ({ req, params, user }) => {
  const body = await readJson(req);
  if (body.action !== "revoke") throw badRequest("only { action: 'revoke' } is supported");
  const key = await prisma.apiKey.update({ where: { id: params.id }, data: { revoked: true } });
  await audit(user, "apikey.revoked", key.name);
  return { id: key.id, revoked: key.revoked };
});
