import { prisma } from "@/lib/db";
import {
  changeIncidentSeverity,
  changeIncidentStatus,
  updateIncidentDetails,
  SEVERITY_KEYS,
  STATUS_KEYS,
  VISIBILITIES,
} from "@/lib/actions";
import { route, readJson, oneOf, str, badRequest } from "@/lib/api";

export const PATCH = route<{ id: string }>("responder", async ({ req, params, user }) => {
  const body = await readJson(req);
  const status = oneOf(body, "status", STATUS_KEYS);
  const severity = oneOf(body, "severity", SEVERITY_KEYS);
  const visibility = oneOf(body, "visibility", VISIBILITIES);
  const title = str(body, "title", { max: 200 });
  const hasDetails = title !== undefined || visibility !== undefined || "summary" in body || "serviceId" in body;
  if (!status && !severity && !hasDetails) throw badRequest("nothing to update");

  await prisma.incident.findUniqueOrThrow({ where: { id: params.id }, select: { id: true } });

  if (hasDetails) {
    await updateIncidentDetails(
      params.id,
      {
        title,
        visibility,
        summary: "summary" in body ? (str(body, "summary", { max: 4000 }) ?? null) : undefined,
        serviceId: "serviceId" in body ? (str(body, "serviceId") ?? null) : undefined,
      },
      user,
    );
  }
  if (severity) await changeIncidentSeverity(params.id, severity, user);
  if (status) await changeIncidentStatus(params.id, status, user);

  return prisma.incident.findUniqueOrThrow({ where: { id: params.id } });
});
