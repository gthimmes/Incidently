// Validation shared by the service / schedule / escalation-policy admin routes.

import { prisma } from "./db";
import { badRequest, int, str, type Json } from "./api";

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export async function parseService(body: Json, existingId?: string) {
  const name = str(body, "name", { required: !existingId, max: 100 });
  const data: Record<string, unknown> = {};
  if (name) data.name = name;

  const rawSlug = str(body, "slug", { max: 60 });
  if (rawSlug !== undefined || (!existingId && name)) {
    const slug = slugify(rawSlug ?? name!);
    if (!slug) throw badRequest("slug must contain letters or numbers");
    data.slug = slug;
  }
  if ("description" in body) data.description = str(body, "description", { max: 500 }) ?? null;
  if ("ownerTeam" in body) data.ownerTeam = str(body, "ownerTeam", { max: 100 }) ?? null;
  const tier = int(body, "tier", { min: 1, max: 3 });
  if (tier !== undefined) data.tier = tier;
  if ("escalationPolicyId" in body) {
    const policyId = str(body, "escalationPolicyId") ?? null;
    if (policyId && !(await prisma.escalationPolicy.findUnique({ where: { id: policyId } }))) {
      throw badRequest("unknown escalation policy");
    }
    data.escalationPolicyId = policyId;
  }

  for (const [field, value] of [["name", data.name], ["slug", data.slug]] as const) {
    if (!value) continue;
    const clash = await prisma.service.findFirst({
      where: { [field]: value, ...(existingId ? { id: { not: existingId } } : {}) },
    });
    if (clash) throw badRequest(`another service already uses that ${field}`);
  }
  return data;
}

export interface ScheduleInput {
  name: string;
  description: string | null;
  rotationDays: number;
  rotationStart?: Date;
  memberIds: string[];
}

export async function parseSchedule(body: Json): Promise<ScheduleInput> {
  const name = str(body, "name", { required: true, max: 100 })!;
  const rotationDays = int(body, "rotationDays", { min: 1, max: 90 }) ?? 7;
  const memberIds = Array.isArray(body.memberIds) ? body.memberIds.filter((x): x is string => typeof x === "string") : [];
  if (new Set(memberIds).size !== memberIds.length) throw badRequest("a person can only appear once in a rotation");
  if (memberIds.length) {
    const found = await prisma.user.count({ where: { id: { in: memberIds }, active: true } });
    if (found !== memberIds.length) throw badRequest("every rotation member must be an active user");
  }
  let rotationStart: Date | undefined;
  if (body.rotationStart) {
    rotationStart = new Date(body.rotationStart as string);
    if (Number.isNaN(rotationStart.getTime())) throw badRequest("rotationStart must be a valid date");
  }
  return { name, description: str(body, "description", { max: 500 }) ?? null, rotationDays, rotationStart, memberIds };
}

export interface PolicyInput {
  name: string;
  description: string | null;
  repeatCount: number;
  levels: { delayMinutes: number; targets: { userId?: string; scheduleId?: string }[] }[];
}

export async function parsePolicy(body: Json): Promise<PolicyInput> {
  const name = str(body, "name", { required: true, max: 100 })!;
  const repeatCount = int(body, "repeatCount", { min: 1, max: 10 }) ?? 1;
  if (!Array.isArray(body.levels) || body.levels.length === 0) throw badRequest("a policy needs at least one level");
  if (body.levels.length > 10) throw badRequest("a policy can have at most 10 levels");

  const levels: PolicyInput["levels"] = [];
  for (const [i, raw] of (body.levels as Json[]).entries()) {
    const delayMinutes = int(raw ?? {}, "delayMinutes", { min: 1, max: 24 * 60 }) ?? 5;
    const rawTargets = Array.isArray(raw?.targets) ? (raw.targets as Json[]) : [];
    if (rawTargets.length === 0) throw badRequest(`level ${i + 1} needs at least one person or schedule to page`);
    const targets: { userId?: string; scheduleId?: string }[] = [];
    for (const t of rawTargets) {
      if (typeof t?.userId === "string" && t.userId) {
        const u = await prisma.user.findUnique({ where: { id: t.userId } });
        if (!u || !u.active) throw badRequest(`level ${i + 1} targets a user who does not exist or is deactivated`);
        targets.push({ userId: u.id });
      } else if (typeof t?.scheduleId === "string" && t.scheduleId) {
        const s = await prisma.schedule.findUnique({ where: { id: t.scheduleId } });
        if (!s) throw badRequest(`level ${i + 1} targets a schedule that does not exist`);
        targets.push({ scheduleId: s.id });
      } else {
        throw badRequest(`level ${i + 1} has a target with neither userId nor scheduleId`);
      }
    }
    levels.push({ delayMinutes, targets });
  }
  return { name, description: str(body, "description", { max: 500 }) ?? null, repeatCount, levels };
}

export function policyLevelsCreate(levels: PolicyInput["levels"]) {
  return levels.map((l, i) => ({
    levelNumber: i + 1,
    delayMinutes: l.delayMinutes,
    targets: { create: l.targets },
  }));
}
