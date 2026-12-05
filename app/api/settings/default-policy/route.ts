import { prisma } from "@/lib/db";
import { route, readJson, str } from "@/lib/api";
import { setDefaultPolicyId } from "@/lib/escalation";
import { audit } from "@/lib/audit";

// The policy used for incidents with no service, or a service without its own policy.
export const PUT = route("admin", async ({ req, user }) => {
  const body = await readJson(req);
  const policyId = str(body, "policyId") ?? null;
  const policy = policyId ? await prisma.escalationPolicy.findUniqueOrThrow({ where: { id: policyId } }) : null;
  await setDefaultPolicyId(policy?.id ?? null);
  await audit(user, "policy.default_set", policy?.name ?? "none");
  return { policyId: policy?.id ?? null };
});
