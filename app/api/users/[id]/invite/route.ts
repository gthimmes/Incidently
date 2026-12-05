import { prisma } from "@/lib/db";
import { route, badRequest } from "@/lib/api";
import { issuePasswordLink } from "@/lib/users";
import { audit } from "@/lib/audit";

// Issue a fresh set-password link for a teammate (invite, or reset if they
// already have a password). Any earlier unused link stops working.
export const POST = route<{ id: string }>("admin", async ({ params, user }) => {
  const target = await prisma.user.findUniqueOrThrow({ where: { id: params.id }, omit: { passwordHash: false } });
  if (!target.active) throw badRequest("reactivate this user first");
  const purpose = target.passwordHash ? "reset" : "invite";
  const result = await issuePasswordLink(target.id, purpose);
  await audit(user, purpose === "reset" ? "user.reset_link_issued" : "user.invited", target.email);
  return { link: result.link, emailed: result.emailed, purpose };
});
