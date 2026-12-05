import { prisma } from "@/lib/db";
import { acknowledgePage } from "@/lib/actions";
import { publicRoute, notFound } from "@/lib/api";

// Acknowledge a page from the link sent by SMS/email. The unguessable token
// in the link is the credential, so this works from a phone lock screen
// without signing in. POST only: mail scanners that pre-fetch links must
// not acknowledge on the responder's behalf.
export const POST = publicRoute<{ token: string }>(async ({ params }) => {
  const page = await prisma.page.findUnique({ where: { ackToken: params.token } });
  if (!page) throw notFound("unknown page");
  const updated = await acknowledgePage(page.id, { via: "link" });
  return { status: updated.status };
});
