import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createApiKey } from "@/lib/apikeys";
import { route, readJson, requiredStr } from "@/lib/api";
import { audit } from "@/lib/audit";

export const GET = route("admin", async () => {
  const keys = await prisma.apiKey.findMany({ orderBy: { createdAt: "desc" } });
  return {
    keys: keys.map((k) => ({
      id: k.id,
      name: k.name,
      prefix: k.prefix,
      revoked: k.revoked,
      lastUsedAt: k.lastUsedAt,
      createdAt: k.createdAt,
    })),
  };
});

export const POST = route("admin", async ({ req, user }) => {
  const body = await readJson(req);
  const key = await createApiKey(requiredStr(body, "name", 100));
  await audit(user, "apikey.created", key.name);
  // the only time the full token ever leaves the server
  return NextResponse.json(key, { status: 201 });
});
