import Link from "next/link";
import { findPasswordToken } from "@/lib/auth-core";
import AuthShell from "../../AuthShell";
import SetPasswordForm from "./SetPasswordForm";

export const dynamic = "force-dynamic";

export default async function SetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await findPasswordToken(token);

  if (!row) {
    return (
      <AuthShell title="This link is no longer valid" subtitle="It has expired or was already used.">
        <p className="text-sm text-dim">
          Ask an admin to send you a new one, or{" "}
          <Link href="/login" className="text-accent hover:underline">go to sign in</Link>.
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={row.purpose === "invite" ? `Welcome, ${row.user.name.split(" ")[0]}` : "Choose a new password"}
      subtitle={`Set a password for ${row.user.email}`}
    >
      <SetPasswordForm token={token} />
    </AuthShell>
  );
}
