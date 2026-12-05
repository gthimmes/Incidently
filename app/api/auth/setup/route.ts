import crypto from "crypto";
import { prisma } from "@/lib/db";
import { createSession, hashPassword, normalizeEmail, passwordProblem } from "@/lib/auth-core";
import { setSessionCookie } from "@/lib/auth";
import { publicRoute, readJson, requiredStr, ApiError, badRequest } from "@/lib/api";
import { needsSetup } from "@/lib/setup";
import { avatarColorFor, validEmail } from "@/lib/users";
import { audit } from "@/lib/audit";

// First-run only: creates the first admin. Refused once anyone can sign in.
export const POST = publicRoute(async ({ req }) => {
  if (!(await needsSetup())) throw new ApiError(403, "setup has already been completed");
  const body = await readJson(req);

  const required = process.env.SETUP_TOKEN;
  if (required) {
    const supplied = typeof body.setupToken === "string" ? body.setupToken : "";
    const a = crypto.createHash("sha256").update(supplied).digest();
    const b = crypto.createHash("sha256").update(required).digest();
    if (!crypto.timingSafeEqual(a, b)) throw new ApiError(403, "setup token is incorrect");
  }

  const name = requiredStr(body, "name", 100);
  const email = normalizeEmail(requiredStr(body, "email", 254));
  if (!validEmail(email)) throw badRequest("email is not valid");
  const problem = passwordProblem(body.password);
  if (problem) throw badRequest(problem);

  const passwordHash = await hashPassword(body.password as string);
  const user = await prisma.user.upsert({
    where: { email },
    create: { name, email, role: "admin", passwordHash, avatarColor: avatarColorFor(email) },
    update: { name, role: "admin", active: true, passwordHash },
  });
  await audit(user, "setup.completed", user.email, "first admin created");

  const { token } = await createSession(user.id, req.headers.get("user-agent"));
  await setSessionCookie(token);
  return { ok: true };
});
