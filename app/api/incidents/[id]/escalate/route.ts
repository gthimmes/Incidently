import { prisma } from "@/lib/db";
import { fireLevel } from "@/lib/escalation";
import { route, badRequest } from "@/lib/api";

export const POST = route<{ id: string }>("responder", async ({ params, user }) => {
  const incident = await prisma.incident.findUniqueOrThrow({ where: { id: params.id } });
  if (incident.status === "resolved") throw badRequest("incident is resolved");
  const latest = await prisma.page.findFirst({
    where: { incidentId: params.id, level: { gt: 0 } },
    orderBy: [{ cycle: "desc" }, { level: "desc" }],
  });
  const nextLevel = (latest?.level ?? 0) + 1;
  const result = await fireLevel(params.id, nextLevel, latest?.cycle ?? 1);
  if (!result.paged.length) {
    throw badRequest(
      result.reason === "no_policy"
        ? "No escalation policy covers this incident — page someone directly instead"
        : "No further escalation levels or no targets resolved",
    );
  }
  await prisma.incidentEvent.create({
    data: {
      incidentId: params.id,
      kind: "escalated",
      message: `Manually escalated to level ${result.level} by ${user.name}`,
      userId: user.id,
    },
  });
  return result;
});
