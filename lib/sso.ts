// Google Workspace single sign-on (OpenID Connect authorization-code flow).
//
// Enabled when GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and APP_URL are set.
// SSO_ALLOWED_DOMAIN restricts sign-in to one Workspace domain (strongly
// recommended). First-time users are created with SSO_DEFAULT_ROLE
// (default: responder) unless SSO_AUTO_PROVISION=0, in which case an admin
// must add them first.

import crypto from "crypto";
import { prisma } from "./db";
import { isRole, normalizeEmail } from "./auth-core";
import { appUrl } from "./config";
import { createUser } from "./users";
import { audit } from "./audit";

export function googleSsoConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && appUrl());
}

export function ssoAllowedDomain(): string | null {
  return process.env.SSO_ALLOWED_DOMAIN?.trim().toLowerCase().replace(/^@/, "") || null;
}

function redirectUri(): string {
  return `${appUrl()}/api/auth/google/callback`;
}

export function newOauthState(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export function googleAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  const domain = ssoAllowedDomain();
  if (domain) params.set("hd", domain);
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

interface GoogleClaims {
  iss?: string;
  aud?: string;
  exp?: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  hd?: string;
}

/** Checks the ID token claims. Returns an error message or null. Exported for tests. */
export function googleClaimsProblem(claims: GoogleClaims, now = Date.now()): string | null {
  if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") return "unexpected issuer";
  if (claims.aud !== process.env.GOOGLE_CLIENT_ID) return "token was issued for a different application";
  if (!claims.exp || claims.exp * 1000 < now) return "token expired";
  if (!claims.email || claims.email_verified !== true) return "Google account has no verified email";
  const domain = ssoAllowedDomain();
  if (domain) {
    const emailDomain = claims.email.toLowerCase().split("@")[1];
    if (emailDomain !== domain || (claims.hd ?? "").toLowerCase() !== domain) {
      return `only @${domain} accounts may sign in`;
    }
  }
  return null;
}

/**
 * Exchanges the authorization code and resolves it to an Incidently user.
 * The ID token arrives directly from Google's token endpoint over TLS, so
 * (per the OpenID Connect spec, 3.1.3.7) its signature need not be checked.
 */
export async function completeGoogleLogin(code: string): Promise<{ userId: string } | { error: string }> {
  let tokenRes: Response;
  try {
    tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: redirectUri(),
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { error: "could not reach Google" };
  }
  if (!tokenRes.ok) return { error: "Google rejected the sign-in" };
  const { id_token } = (await tokenRes.json()) as { id_token?: string };
  const payload = id_token?.split(".")[1];
  if (!payload) return { error: "Google returned no identity" };

  let claims: GoogleClaims;
  try {
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return { error: "Google returned an unreadable identity" };
  }
  const problem = googleClaimsProblem(claims);
  if (problem) return { error: problem };

  const email = normalizeEmail(claims.email!);
  let user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    if (process.env.SSO_AUTO_PROVISION === "0") {
      return { error: "you do not have an Incidently account — ask an admin to add you" };
    }
    // the very first account becomes the admin, so a fresh install is usable
    const first = (await prisma.user.count()) === 0;
    const role = first ? "admin" : isRole(process.env.SSO_DEFAULT_ROLE) ? process.env.SSO_DEFAULT_ROLE : "responder";
    user = await createUser({ name: claims.name || email.split("@")[0], email, role });
    await audit(null, "user.created", user.email, `first Google sign-in (${role})`);
  }
  if (!user.active) return { error: "your account has been deactivated" };
  return { userId: user.id };
}
