import { rotateIngestToken } from "@/lib/alerts";
import { route, badRequest } from "@/lib/api";
import { audit } from "@/lib/audit";

// Replace the alert-ingest token. Every monitoring tool using the old one
// must be updated, so this is an explicit admin action.
export const POST = route("admin", async ({ user }) => {
  if (process.env.INGEST_TOKEN) {
    throw badRequest("The ingest token is fixed by the INGEST_TOKEN environment variable; change it there.");
  }
  const token = await rotateIngestToken();
  await audit(user, "ingest_token.rotated");
  return { token };
});
