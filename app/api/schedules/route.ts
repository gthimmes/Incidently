import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { route, readJson } from "@/lib/api";
import { parseSchedule } from "@/lib/catalog";
import { audit } from "@/lib/audit";

export const POST = route("admin", async ({ req, user }) => {
  const input = await parseSchedule(await readJson(req));
  const schedule = await prisma.schedule.create({
    data: {
      name: input.name,
      description: input.description,
      rotationDays: input.rotationDays,
      rotationStart: input.rotationStart ?? new Date(),
      members: { create: input.memberIds.map((userId, position) => ({ userId, position })) },
    },
  });
  await audit(user, "schedule.created", schedule.name, `${input.memberIds.length} member(s)`);
  return NextResponse.json(schedule, { status: 201 });
});
