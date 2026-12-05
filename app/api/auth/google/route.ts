import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { publicRoute, notFound } from "@/lib/api";
import { googleAuthUrl, googleSsoConfigured, newOauthState } from "@/lib/sso";

const OAUTH_STATE_COOKIE = "incidently_oauth_state";

// Starts Google sign-in: remember a random state value, then send the browser to Google.
export const GET = publicRoute(async () => {
  if (!googleSsoConfigured()) throw notFound("Google sign-in is not configured");
  const state = newOauthState();
  (await cookies()).set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: (process.env.APP_URL ?? "").startsWith("https://"),
    path: "/api/auth/google",
    maxAge: 600,
  });
  return NextResponse.redirect(googleAuthUrl(state));
});
