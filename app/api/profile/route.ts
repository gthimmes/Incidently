import { prisma } from "@/lib/db";
import { route, readJson, str, badRequest, ApiError } from "@/lib/api";
import { createSession, destroyUserSessions, hashPassword, passwordProblem, verifyPassword } from "@/lib/auth-core";
import { setSessionCookie } from "@/lib/auth";
import { normalizePhone, validTimezone } from "@/lib/users";
import { audit } from "@/lib/audit";

// Edit your own contact details, or change your password.
export const PATCH = route("observer", async ({ req, user }) => {
  const body = await readJson(req);
  const data: Record<string, unknown> = {};

  const name = str(body, "name", { max: 100 });
  if (name) data.name = name;
  if ("phone" in body) {
    try {
      data.phone = normalizePhone(body.phone);
    } catch (e) {
      throw badRequest((e as Error).message);
    }
  }
  const timezone = str(body, "timezone", { max: 60 });
  if (timezone) {
    if (!validTimezone(timezone)) throw badRequest("timezone is not a valid IANA zone, e.g. America/Denver");
    data.timezone = timezone;
  }

  let passwordChanged = false;
  if (body.newPassword !== undefined) {
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, omit: { passwordHash: false } });
    // someone with an existing password must prove they know it
    if (row.passwordHash && !(await verifyPassword(String(body.currentPassword ?? ""), row.passwordHash))) {
      throw new ApiError(403, "Current password is incorrect");
    }
    const problem = passwordProblem(body.newPassword);
    if (problem) throw badRequest(problem);
    data.passwordHash = await hashPassword(body.newPassword as string);
    passwordChanged = true;
  }

  if (Object.keys(data).length === 0) throw badRequest("nothing to update");
  await prisma.user.update({ where: { id: user.id }, data });

  if (passwordChanged) {
    // sign out everywhere else, keep this browser signed in
    await destroyUserSessions(user.id);
    const { token } = await createSession(user.id, req.headers.get("user-agent"));
    await setSessionCookie(token);
    await audit(user, "user.password_changed", user.email);
  }
  return { ok: true };
});
