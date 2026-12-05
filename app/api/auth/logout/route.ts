import { destroySession } from "@/lib/auth-core";
import { clearSessionCookie, sessionToken } from "@/lib/auth";
import { publicRoute } from "@/lib/api";

export const POST = publicRoute(async () => {
  await destroySession(await sessionToken());
  await clearSessionCookie();
  return { ok: true };
});
