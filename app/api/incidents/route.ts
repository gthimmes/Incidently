import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { declareIncident, SEVERITY_KEYS, VISIBILITIES } from "@/lib/actions";
import { sweepEscalations } from "@/lib/escalation";
import { route, readJson, str, oneOf, badRequest } from "@/lib/api";

export const POST = route("responder", async ({ req, user }) => {
  const body = await readJson(req);
  const title = str(body, "title", { max: 200 });
  if (!title || !body.severity) throw badRequest("title and severity are required");
  const severity = oneOf(body, "severity", SEVERITY_KEYS, true);
  const serviceId = str(body, "serviceId");
  if (serviceId) await prisma.service.findUniqueOrThrow({ where: { id: serviceId }, select: { id: true } });
  const incident = await declareIncident({
    title,
    summary: str(body, "summary", { max: 4000 }),
    severity,
    serviceId,
    visibility: oneOf(body, "visibility", VISIBILITIES),
    actor: user,
  });
  return NextResponse.json(incident, { status: 201 });
});

// Run the escalation sweep now instead of waiting for the next tick.
export const GET = route("responder", async () => sweepEscalations());
