import { prisma } from "@/lib/db";
import { route, readJson, badRequest } from "@/lib/api";
import { parsePolicy, policyLevelsCreate } from "@/lib/catalog";
import { getDefaultPolicyId, setDefaultPolicyId } from "@/lib/escalation";
import { audit } from "@/lib/audit";

// Replace a policy's settings and its whole ladder of levels.
export const PUT = route<{ id: string }>("admin", async ({ req, params, user }) => {
  await prisma.escalationPolicy.findUniqueOrThrow({ where: { id: params.id } });
  const input = await parsePolicy(await readJson(req));
  const [, policy] = await prisma.$transaction([
    prisma.escalationLevel.deleteMany({ where: { policyId: params.id } }),
    prisma.escalationPolicy.update({
      where: { id: params.id },
      data: {
        name: input.name,
        description: input.description,
        repeatCount: input.repeatCount,
        levels: { create: policyLevelsCreate(input.levels) },
      },
    }),
  ]);
  await audit(user, "policy.updated", policy.name, `${input.levels.length} level(s), repeats ${input.repeatCount}×`);
  return policy;
});

export const DELETE = route<{ id: string }>("admin", async ({ params, user }) => {
  const policy = await prisma.escalationPolicy.findUniqueOrThrow({
    where: { id: params.id },
    include: { services: true },
  });
  if (policy.services.length > 0) {
    throw badRequest(
      `${policy.name} still covers: ${policy.services.map((s) => s.name).join(", ")}. Move those services to another policy first.`,
    );
  }
  if ((await getDefaultPolicyId()) === policy.id) await setDefaultPolicyId(null);
  await prisma.escalationPolicy.delete({ where: { id: policy.id } });
  await audit(user, "policy.deleted", policy.name);
  return { ok: true };
});
