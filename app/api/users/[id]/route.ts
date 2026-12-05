import { prisma } from "@/lib/db";
import { route, readJson, oneOf, str, badRequest } from "@/lib/api";
import { ROLES, destroyUserSessions } from "@/lib/auth-core";
import { normalizePhone, otherActiveAdmins, setUserActive, validTimezone } from "@/lib/users";
import { audit } from "@/lib/audit";

// Edit a teammate: name, phone, timezone, role, or active/deactivated.
export const PATCH = route<{ id: string }>("admin", async ({ req, params, user }) => {
  const body = await readJson(req);
  const target = await prisma.user.findUniqueOrThrow({ where: { id: params.id } });
  const data: Record<string, unknown> = {};
  const changes: string[] = [];

  const name = str(body, "name", { max: 100 });
  if (name && name !== target.name) {
    data.name = name;
    changes.push("name");
  }
  if ("phone" in body) {
    try {
      const phone = normalizePhone(body.phone);
      if (phone !== target.phone) {
        data.phone = phone;
        changes.push("phone");
      }
    } catch (e) {
      throw badRequest((e as Error).message);
    }
  }
  const timezone = str(body, "timezone", { max: 60 });
  if (timezone && timezone !== target.timezone) {
    if (!validTimezone(timezone)) throw badRequest("timezone is not a valid IANA zone, e.g. America/Denver");
    data.timezone = timezone;
    changes.push("timezone");
  }

  const role = oneOf(body, "role", ROLES);
  const deactivating = body.active === false && target.active;
  const demoting = role !== undefined && role !== target.role && target.role === "admin";
  if ((deactivating || demoting) && target.role === "admin" && (await otherActiveAdmins(target.id)) === 0) {
    throw badRequest("This is the only active admin. Make someone else an admin first.");
  }
  if (deactivating && target.id === user.id) throw badRequest("You cannot deactivate your own account");

  if (role !== undefined && role !== target.role) {
    data.role = role;
    changes.push(`role ${target.role} → ${role}`);
  }
  if (Object.keys(data).length) await prisma.user.update({ where: { id: target.id }, data });
  // a role change takes effect immediately, but end sessions on demotion to be safe
  if (demoting) await destroyUserSessions(target.id);

  if (typeof body.active === "boolean" && body.active !== target.active) {
    await setUserActive(target.id, body.active);
    changes.push(body.active ? "reactivated" : "deactivated");
  }

  if (changes.length) await audit(user, "user.updated", target.email, changes.join(", "));
  const fresh = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
  return { id: fresh.id, name: fresh.name, email: fresh.email, role: fresh.role, phone: fresh.phone, active: fresh.active };
});
