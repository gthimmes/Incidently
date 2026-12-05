import { prisma } from "./db";
import { googleSsoConfigured } from "./sso";

/**
 * First-run state: nobody is able to sign in yet (no user has a password
 * and SSO is not configured), so /setup may create the first admin.
 * If SETUP_TOKEN is set, the setup form also requires it.
 */
export async function needsSetup(): Promise<boolean> {
  if (googleSsoConfigured()) return false;
  const withPassword = await prisma.user.count({ where: { passwordHash: { not: null }, active: true } });
  return withPassword === 0;
}
