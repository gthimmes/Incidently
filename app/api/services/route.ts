import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { route, readJson } from "@/lib/api";
import { parseService } from "@/lib/catalog";
import { audit } from "@/lib/audit";

export const POST = route("admin", async ({ req, user }) => {
  const data = await parseService(await readJson(req));
  const service = await prisma.service.create({ data: data as { name: string; slug: string } });
  await audit(user, "service.created", service.name);
  return NextResponse.json(service, { status: 201 });
});
