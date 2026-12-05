import { prisma } from "@/lib/db";
import { route, readJson, requiredStr, badRequest } from "@/lib/api";
import { SEVERITIES } from "@/lib/constants";
import { audit } from "@/lib/audit";

// Replace the response checklist used for new incidents of one severity.
// Incidents already declared keep the checklist they started with.
export const PUT = route<{ severity: string }>("admin", async ({ req, params, user }) => {
  if (!(params.severity in SEVERITIES)) throw badRequest("unknown severity");
  const body = await readJson(req);
  const name = requiredStr(body, "name", 100);
  if (!Array.isArray(body.items)) throw badRequest("items must be a list of strings");
  const items = body.items
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim())
    .filter(Boolean);
  if (items.length > 30) throw badRequest("a checklist can have at most 30 items");
  if (items.some((x) => x.length > 300)) throw badRequest("checklist items must be at most 300 characters");

  const template = await prisma.checklistTemplate.upsert({
    where: { severity: params.severity },
    create: { severity: params.severity, name },
    update: { name },
  });
  await prisma.$transaction([
    prisma.checklistTemplateItem.deleteMany({ where: { templateId: template.id } }),
    prisma.checklistTemplateItem.createMany({
      data: items.map((text, i) => ({ templateId: template.id, order: i + 1, text })),
    }),
  ]);
  await audit(user, "checklist.updated", params.severity.toUpperCase(), `${items.length} item(s)`);
  return { severity: params.severity, name, items };
});
