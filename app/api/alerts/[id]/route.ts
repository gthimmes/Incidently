import { prisma } from "@/lib/db";
import { promoteAlert } from "@/lib/alerts";
import { route, readJson, badRequest } from "@/lib/api";

export const PATCH = route<{ id: string }>("responder", async ({ req, params, user }) => {
  const body = await readJson(req);

  if (body.action === "promote") return promoteAlert(params.id, user);

  if (body.status === "acked" || body.status === "resolved") {
    return prisma.alert.update({
      where: { id: params.id },
      data: {
        status: body.status,
        resolvedAt: body.status === "resolved" ? new Date() : undefined,
      },
    });
  }

  throw badRequest("nothing to do");
});
