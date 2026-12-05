import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { route, readJson, requiredStr, str, oneOf, date } from "@/lib/api";

export const POST = route<{ id: string }>("responder", async ({ req, params, user }) => {
  const body = await readJson(req);
  const title = requiredStr(body, "title", 300);
  await prisma.incident.findUniqueOrThrow({ where: { id: params.id }, select: { id: true } });
  const item = await prisma.actionItem.create({
    data: {
      incidentId: params.id,
      title,
      description: str(body, "description", { max: 4000 }),
      priority: oneOf(body, "priority", ["high", "medium", "low"]) ?? "medium",
      kind: oneOf(body, "kind", ["remediation", "follow_up", "investigation"]) ?? "remediation",
      assigneeId: str(body, "assigneeId") ?? null,
      dueAt: date(body, "dueAt") ?? null,
    },
  });
  await prisma.incidentEvent.create({
    data: { incidentId: params.id, kind: "action_item", message: `Action item created: ${title}`, userId: user.id },
  });
  return NextResponse.json(item, { status: 201 });
});
