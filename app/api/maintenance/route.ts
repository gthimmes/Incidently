import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { broadcastToSlack } from "@/lib/slack";
import { route, readJson, badRequest, notFound, str } from "@/lib/api";

export const POST = route("responder", async ({ req }) => {
  const body = await readJson(req);
  const title = str(body, "title", { max: 200 });
  const serviceId = str(body, "serviceId");
  if (!title || !serviceId || !body.startsAt || !body.endsAt) {
    throw badRequest("title, serviceId, startsAt, and endsAt are required");
  }
  const startsAt = new Date(body.startsAt as string);
  const endsAt = new Date(body.endsAt as string);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw badRequest("startsAt and endsAt must be valid dates");
  }
  if (!(startsAt < endsAt)) throw badRequest("endsAt must be after startsAt");
  const service = await prisma.service.findUnique({ where: { id: serviceId } });
  if (!service) throw notFound("unknown service");

  const window = await prisma.maintenanceWindow.create({
    data: { title, notes: str(body, "notes", { max: 2000 }), serviceId, startsAt, endsAt },
  });
  await broadcastToSlack({
    text: `:wrench: Maintenance scheduled for *${service.name}*: ${title} (${startsAt.toISOString()} → ${endsAt.toISOString()})`,
  });
  return NextResponse.json(window, { status: 201 });
});
