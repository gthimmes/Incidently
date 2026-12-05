import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { route, readJson, requiredStr, oneOf, str, badRequest, ApiError } from "@/lib/api";
import { ROLES, normalizeEmail } from "@/lib/auth-core";
import { createUser, issuePasswordLink, normalizePhone, validEmail, validTimezone } from "@/lib/users";
import { googleSsoConfigured } from "@/lib/sso";
import { audit } from "@/lib/audit";

// Add a teammate. Returns a one-time set-password link (also emailed when
// SMTP is configured) unless the organisation signs in with Google only.
export const POST = route("admin", async ({ req, user }) => {
  const body = await readJson(req);
  const name = requiredStr(body, "name", 100);
  const email = normalizeEmail(requiredStr(body, "email", 254));
  if (!validEmail(email)) throw badRequest("email is not valid");
  const role = oneOf(body, "role", ROLES) ?? "responder";
  const timezone = str(body, "timezone", { max: 60 });
  if (timezone && !validTimezone(timezone)) throw badRequest("timezone is not a valid IANA zone, e.g. America/Denver");
  let phone: string | null;
  try {
    phone = normalizePhone(body.phone);
  } catch (e) {
    throw badRequest((e as Error).message);
  }
  if (await prisma.user.findUnique({ where: { email } })) throw new ApiError(409, "someone with that email already exists");

  const created = await createUser({ name, email, role, phone, timezone });
  await audit(user, "user.created", created.email, `role ${role}`);

  const wantsLink = body.sendInvite !== false;
  const invite = wantsLink ? await issuePasswordLink(created.id, "invite") : null;
  return NextResponse.json(
    {
      id: created.id,
      name: created.name,
      email: created.email,
      role: created.role,
      inviteLink: invite?.link ?? null,
      inviteEmailed: invite?.emailed ?? false,
      googleSignIn: googleSsoConfigured(),
    },
    { status: 201 },
  );
});
