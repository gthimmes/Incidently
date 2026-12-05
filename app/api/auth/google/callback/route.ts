import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { publicRoute, notFound } from "@/lib/api";
import { createSession } from "@/lib/auth-core";
import { setSessionCookie } from "@/lib/auth";
import { appUrl } from "@/lib/config";
import { completeGoogleLogin, googleSsoConfigured } from "@/lib/sso";

const OAUTH_STATE_COOKIE = "incidently_oauth_state";

export const GET = publicRoute(async ({ req }) => {
  if (!googleSsoConfigured()) throw notFound("Google sign-in is not configured");
  const base = appUrl()!;
  const fail = (message: string) =>
    NextResponse.redirect(`${base}/login?error=${encodeURIComponent(message)}`);

  const jar = await cookies();
  const expected = jar.get(OAUTH_STATE_COOKIE)?.value;
  jar.delete({ name: OAUTH_STATE_COOKIE, path: "/api/auth/google" });
  const state = req.nextUrl.searchParams.get("state");
  const code = req.nextUrl.searchParams.get("code");
  if (!expected || !state || state !== expected) return fail("Sign-in expired — please try again");
  if (!code) return fail("Google sign-in was cancelled");

  const result = await completeGoogleLogin(code);
  if ("error" in result) return fail(result.error);

  const { token } = await createSession(result.userId, req.headers.get("user-agent"));
  await setSessionCookie(token);
  return NextResponse.redirect(`${base}/`);
});
