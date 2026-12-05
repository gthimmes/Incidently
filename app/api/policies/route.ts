import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { route, readJson } from "@/lib/api";
import { parsePolicy, policyLevelsCreate } from "@/lib/catalog";
import { audit } from "@/lib/audit";

export const POST = route("admin", async ({ req, user }) => {
  const input = await parsePolicy(await readJson(req));
  const policy = await prisma.escalationPolicy.create({
    data: {
      name: input.name,
      description: input.description,
      repeatCount: input.repeatCount,
      levels: { create: policyLevelsCreate(input.levels) },
    },
  });
  await audit(user, "policy.created", policy.name, `${input.levels.length} level(s)`);
  return NextResponse.json(policy, { status: 201 });
});
