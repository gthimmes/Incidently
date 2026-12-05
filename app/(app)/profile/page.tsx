import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import ProfileForm from "./ProfileForm";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const me = await requireUser();
  const row = await prisma.user.findUniqueOrThrow({ where: { id: me.id }, omit: { passwordHash: false } });
  return (
    <div className="space-y-5 animate-in max-w-2xl">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">Your profile</h1>
        <p className="text-dim text-sm mt-0.5">How Incidently reaches you when you are paged.</p>
      </header>
      <ProfileForm
        initial={{ name: row.name, email: row.email, phone: row.phone ?? "", timezone: row.timezone }}
        hasPassword={Boolean(row.passwordHash)}
      />
    </div>
  );
}
