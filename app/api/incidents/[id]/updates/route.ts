import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { broadcastToSlack } from "@/lib/slack";
import { emitWebhookEvent, incidentSnapshot } from "@/lib/webhooks";
import { route, readJson, requiredStr } from "@/lib/api";

export const POST = route<{ id: string }>("responder", async ({ req, params, user }) => {
  const body = await readJson(req);
  const text = requiredStr(body, "body", 4000);
  const incident = await prisma.incident.findUniqueOrThrow({ where: { id: params.id } });

  const update = await prisma.statusUpdate.create({
    data: { incidentId: params.id, body: text, status: incident.status, authorId: user.id },
  });
  await prisma.incidentEvent.create({
    data: {
      incidentId: params.id,
      kind: "update_published",
      message: `Status update published: "${text.slice(0, 120)}"`,
      userId: user.id,
    },
  });
  await broadcastToSlack({ incidentId: params.id, text: `:mega: *INC-${incident.number} update* — ${text}` });
  const svc = incident.serviceId
    ? await prisma.service.findUnique({ where: { id: incident.serviceId } })
    : null;
  await emitWebhookEvent("incident.update_published", { ...incidentSnapshot(incident, svc?.name), update: text });
  return NextResponse.json(update, { status: 201 });
});
