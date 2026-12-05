// Next.js side of authentication: the session cookie and "who is making
// this request" for pages. API routes use the wrapper in lib/api.ts.

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  SESSION_MAX_AGE_SECONDS,
  roleAtLeast,
  userForSessionToken,
  type Role,
  type SessionUser,
} from "./auth-core";
import { SESSION_COOKIE } from "./session-cookie";

export { SESSION_COOKIE };

/** Cookies are marked Secure whenever the app is served over https. */
function secureCookies(): boolean {
  return (process.env.APP_URL ?? "").startsWith("https://");
}

export async function setSessionCookie(token: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(),
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function sessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** The signed-in user for this request, or null. Looked up once per request. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  return userForSessionToken(await sessionToken());
});

/**
 * For pages: returns the signed-in user, redirecting to /login when there is
 * none and to the dashboard when the role is too low. Every protected page
 * calls this itself; the proxy redirect is only a convenience.
 */
export async function requireUser(min: Role = "observer"): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!roleAtLeast(user.role, min)) redirect("/?denied=1");
  return user;
}
