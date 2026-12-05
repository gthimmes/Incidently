import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { route, readJson, str, badRequest } from "@/lib/api";

export const POST = route("responder", async ({ req }) => {
  const body = await readJson(req);
  const title = str(body, "title", { max: 200 });
  if (!title) throw badRequest("title required");
  const content = typeof body.content === "string" ? body.content : "";
  if (content.length > 100_000) throw badRequest("content is too long");
  const rb = await prisma.runbook.create({
    data: { title, content, serviceId: str(body, "serviceId") ?? null },
  });
  return NextResponse.json(rb, { status: 201 });
});
