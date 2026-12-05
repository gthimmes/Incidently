import { prisma } from "@/lib/db";
import { route, readJson, oneOf, str, date } from "@/lib/api";
import { ACTION_ITEM_STATUSES } from "@/lib/constants";

const STATUSES = Object.keys(ACTION_ITEM_STATUSES);
const PRIORITIES = ["high", "medium", "low"] as const;

export const PATCH = route<{ id: string }>("responder", async ({ req, params }) => {
  const body = await readJson(req);
  const patch: Record<string, unknown> = {};
  const status = oneOf(body, "status", STATUSES);
  if (status) patch.status = status;
  const priority = oneOf(body, "priority", PRIORITIES);
  if (priority) patch.priority = priority;
  const title = str(body, "title", { max: 300 });
  if (title) patch.title = title;
  if ("assigneeId" in body) patch.assigneeId = str(body, "assigneeId") ?? null;
  if ("dueAt" in body) patch.dueAt = date(body, "dueAt") ?? null;
  return prisma.actionItem.update({ where: { id: params.id }, data: patch });
});

export const DELETE = route<{ id: string }>("responder", async ({ params }) => {
  await prisma.actionItem.delete({ where: { id: params.id } });
  return { ok: true };
});
