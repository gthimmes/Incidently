import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { route, readJson, requiredStr } from "@/lib/api";

export const POST = route<{ id: string }>("responder", async ({ req, params, user }) => {
  const body = await readJson(req);
  const message = requiredStr(body, "message", 4000);
  await prisma.incident.findUniqueOrThrow({ where: { id: params.id }, select: { id: true } });
  const event = await prisma.incidentEvent.create({
    data: { incidentId: params.id, kind: "note", message, userId: user.id },
  });
  return NextResponse.json(event, { status: 201 });
});
