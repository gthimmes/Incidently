import { redirect } from "next/navigation";
import { needsSetup } from "@/lib/setup";
import AuthShell from "../AuthShell";
import SetupForm from "./SetupForm";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  if (!(await needsSetup())) redirect("/login");
  return (
    <AuthShell title="Welcome — create the first admin" subtitle="This account can add the rest of the team.">
      <SetupForm needsToken={Boolean(process.env.SETUP_TOKEN)} />
    </AuthShell>
  );
}
