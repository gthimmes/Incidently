import { prisma } from "@/lib/db";
import { INCIDENT_ROLES } from "@/lib/constants";
import { route, readJson, oneOf, requiredStr, badRequest } from "@/lib/api";
import { inviteToIncidentChannel } from "@/lib/slack";

const ROLE_KEYS = Object.keys(INCIDENT_ROLES) as (keyof typeof INCIDENT_ROLES)[];

export const POST = route<{ id: string }>("responder", async ({ req, params, user }) => {
  const body = await readJson(req);
  if (!body.role || !body.userId) throw badRequest("role and userId required");
  const role = oneOf(body, "role", ROLE_KEYS, true);
  const userId = requiredStr(body, "userId");
  const assignee = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!assignee.active) throw badRequest(`${assignee.name} is deactivated`);
  const incident = await prisma.incident.findUniqueOrThrow({ where: { id: params.id } });
  const assignment = await prisma.incidentRole.upsert({
    where: { incidentId_role: { incidentId: params.id, role } },
    create: { incidentId: params.id, role, userId },
    update: { userId },
  });
  await prisma.incidentEvent.create({
    data: {
      incidentId: params.id,
      kind: "role_assigned",
      message: `${assignee.name} assigned as ${INCIDENT_ROLES[role].label}`,
      userId: user.id,
    },
  });
  if (incident.slackChannelId) await inviteToIncidentChannel(incident.slackChannelId, [assignee.email]);
  return assignment;
});
