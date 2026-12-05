// Deployment configuration read from the environment.

/** Public base URL of this deployment (no trailing slash), or null if unset. */
export function appUrl(): string | null {
  const raw = process.env.APP_URL?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

/** Shown on the public status page and in outbound messages. */
export function orgName(): string {
  return process.env.ORG_NAME?.trim() || "Incidently";
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/** Demo helpers (sample alerts, the webhook echo receiver) are off in production unless explicitly enabled. */
export function demoToolsEnabled(): boolean {
  return !isProduction() || process.env.ENABLE_DEMO_TOOLS === "1";
}

/** STATUS_PAGE_PRIVATE=1 puts the status page behind sign-in (for internal-only deployments). */
export function statusPagePrivate(): boolean {
  return process.env.STATUS_PAGE_PRIVATE === "1";
}
