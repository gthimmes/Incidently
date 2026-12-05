import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { pageUserManually } from "@/lib/escalation";
import { route, readJson, requiredStr, badRequest } from "@/lib/api";

// Page one specific person for this incident, outside the escalation policy.
export const POST = route<{ id: string }>("responder", async ({ req, params, user }) => {
  const body = await readJson(req);
  const userId = requiredStr(body, "userId");
  const incident = await prisma.incident.findUniqueOrThrow({ where: { id: params.id } });
  if (incident.status === "resolved") throw badRequest("incident is resolved");
  const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!target.active) throw badRequest(`${target.name} is deactivated`);
  const open = await prisma.page.findFirst({ where: { incidentId: params.id, userId, status: "pending" } });
  if (open) throw badRequest(`${target.name} already has an unacknowledged page for this incident`);
  const page = await pageUserManually(params.id, userId, user);
  return NextResponse.json({ id: page.id, status: page.status }, { status: 201 });
});
