import { prisma } from "@/lib/db";
import { loginBlocked, normalizeEmail, recordLoginFailure } from "@/lib/auth-core";
import { publicRoute, readJson } from "@/lib/api";
import { issuePasswordLink } from "@/lib/users";

// Emails a reset link when the account exists and email delivery is
// configured. Always answers the same way so it cannot be used to discover
// which addresses have accounts.
export const POST = publicRoute(async ({ req }) => {
  const body = await readJson(req);
  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const key = `forgot:${email}`;
  if (email && !loginBlocked(key)) {
    recordLoginFailure(key); // throttles repeated reset emails to one address
    const user = await prisma.user.findUnique({ where: { email } });
    if (user?.active) await issuePasswordLink(user.id, "reset");
  }
  return { ok: true };
});
