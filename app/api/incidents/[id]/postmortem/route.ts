import { prisma } from "@/lib/db";
import { route, readJson, oneOf, badRequest } from "@/lib/api";
import { PM_STATUSES } from "@/lib/constants";

const TEXT_FIELDS = [
  "summary", "impact", "rootCause", "timelineNotes",
  "whatWentWell", "whatWentPoorly", "whereWeGotLucky",
] as const;

export const PUT = route<{ id: string }>("responder", async ({ req, params }) => {
  const body = await readJson(req);
  const patch: Record<string, string> = {};
  for (const f of TEXT_FIELDS) {
    if (typeof body[f] === "string") {
      if ((body[f] as string).length > 20_000) throw badRequest(`${f} is too long`);
      patch[f] = body[f] as string;
    }
  }
  const status = oneOf(body, "status", Object.keys(PM_STATUSES));
  if (status) patch.status = status;

  await prisma.incident.findUniqueOrThrow({ where: { id: params.id }, select: { id: true } });
  return prisma.postmortem.upsert({
    where: { incidentId: params.id },
    create: { incidentId: params.id, ...patch },
    update: patch,
  });
});
