// User administration shared by the API routes, first-run setup, SSO and the CLI.

import { prisma } from "./db";
import { createPasswordToken, destroyUserSessions, isRole, normalizeEmail, type Role } from "./auth-core";
import { appUrl, orgName } from "./config";
import { sendEmail, smtpConfigured } from "./notify";

const AVATAR_COLORS = ["#6366f1", "#ec4899", "#14b8a6", "#f59e0b", "#8b5cf6", "#06b6d4", "#ef4444", "#22c55e", "#f97316", "#3b82f6"];

export function avatarColorFor(email: string): string {
  let h = 0;
  for (const ch of email) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

/** Returns the phone in E.164 form, null for empty, or throws on anything else. */
export function normalizePhone(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string") throw new Error("phone must be a string");
  const cleaned = raw.replace(/[\s().-]/g, "");
  if (!cleaned) return null;
  if (!/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    throw new Error("phone must be in international format, e.g. +13035550100");
  }
  return cleaned;
}

export function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export async function createUser(opts: { name: string; email: string; role?: string; phone?: string | null; timezone?: string }) {
  const email = normalizeEmail(opts.email);
  if (!validEmail(email)) throw new Error("email is not valid");
  const role: Role = isRole(opts.role) ? opts.role : "responder";
  return prisma.user.create({
    data: {
      name: opts.name.trim(),
      email,
      role,
      phone: normalizePhone(opts.phone),
      timezone: opts.timezone && validTimezone(opts.timezone) ? opts.timezone : undefined,
      avatarColor: avatarColorFor(email),
    },
  });
}

/** How many active admins would remain if this user stopped being one. */
export async function otherActiveAdmins(userId: string): Promise<number> {
  return prisma.user.count({ where: { role: "admin", active: true, id: { not: userId } } });
}

/**
 * Issues a one-time set-password link for a user and emails it when SMTP
 * is configured. The link is always returned so an admin can pass it on
 * by hand; `emailed` says whether it really went out.
 */
export async function issuePasswordLink(userId: string, purpose: "invite" | "reset") {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const token = await createPasswordToken(userId, purpose);
  const base = appUrl();
  const path = `/set-password/${token}`;
  const link = base ? `${base}${path}` : path;
  let emailed = false;
  if (base && smtpConfigured()) {
    const result = await sendEmail({
      to: user.email,
      userId: user.id,
      subject:
        purpose === "invite"
          ? `You have been invited to ${orgName()} incident response`
          : "Reset your Incidently password",
      text:
        (purpose === "invite"
          ? `Hi ${user.name},\n\nYou have been added to Incidently, where ${orgName()} runs incident response and on-call.\n\nSet your password to get started (link valid for 7 days):\n`
          : `Hi ${user.name},\n\nUse this link to choose a new password (valid for 2 hours):\n`) +
        `${link}\n\nIf you were not expecting this, you can ignore this email.\n`,
    });
    emailed = result.delivered;
  }
  return { link, path, emailed };
}

/** Deactivate: cannot sign in, is never paged, keeps their history. */
export async function setUserActive(userId: string, active: boolean) {
  const user = await prisma.user.update({ where: { id: userId }, data: { active } });
  if (!active) await destroyUserSessions(userId);
  return user;
}
