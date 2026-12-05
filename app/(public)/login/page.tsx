import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { needsSetup } from "@/lib/setup";
import { googleSsoConfigured, ssoAllowedDomain } from "@/lib/sso";
import { smtpConfigured } from "@/lib/notify";
import AuthShell from "../AuthShell";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

/** Only same-site paths are valid post-login destinations. */
function safeNext(next: string | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  if (await getCurrentUser()) redirect(safeNext(next));
  if (await needsSetup()) redirect("/setup");

  return (
    <AuthShell title="Sign in" subtitle="Incident response and on-call">
      <LoginForm
        next={safeNext(next)}
        initialError={error ?? ""}
        google={googleSsoConfigured()}
        googleDomain={ssoAllowedDomain()}
        canReset={smtpConfigured()}
      />
    </AuthShell>
  );
}
