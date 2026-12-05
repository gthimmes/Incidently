import AuthShell from "../AuthShell";
import ForgotForm from "./ForgotForm";
import { smtpConfigured } from "@/lib/notify";

export const dynamic = "force-dynamic";

export default function ForgotPage() {
  return (
    <AuthShell title="Reset your password" subtitle="We will email you a link to choose a new one.">
      {smtpConfigured() ? (
        <ForgotForm />
      ) : (
        <p className="text-sm text-dim">
          Email delivery is not configured on this deployment. Ask an admin to generate a reset link for you
          from the Team page.
        </p>
      )}
    </AuthShell>
  );
}
