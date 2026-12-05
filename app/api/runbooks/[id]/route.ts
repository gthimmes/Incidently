import { prisma } from "@/lib/db";
import { route, readJson, requiredStr, str, badRequest } from "@/lib/api";

export const PUT = route<{ id: string }>("responder", async ({ req, params }) => {
  const body = await readJson(req);
  const content = typeof body.content === "string" ? body.content : "";
  if (content.length > 100_000) throw badRequest("content is too long");
  return prisma.runbook.update({
    where: { id: params.id },
    data: { title: requiredStr(body, "title", 200), content, serviceId: str(body, "serviceId") ?? null },
  });
});

export const DELETE = route<{ id: string }>("responder", async ({ params }) => {
  await prisma.runbook.delete({ where: { id: params.id } });
  return { ok: true };
});
