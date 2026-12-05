import Link from "next/link";
import { prisma } from "@/lib/db";
import AuthShell from "../../AuthShell";
import AckButton from "./AckButton";

export const dynamic = "force-dynamic";

// Landing page for the acknowledge link in a page's SMS/email.
export default async function AckPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const page = await prisma.page.findUnique({
    where: { ackToken: token },
    include: { incident: true, user: true },
  });

  if (!page) {
    return (
      <AuthShell title="Page not found" subtitle="This acknowledge link is not valid.">
        <Link href="/login" className="text-accent hover:underline text-sm">Open Incidently</Link>
      </AuthShell>
    );
  }

  const inc = page.incident;
  const done = page.status === "acknowledged";
  const closed = inc.status === "resolved" || page.status === "resolved";

  return (
    <AuthShell title={`${inc.severity.toUpperCase()} · INC-${inc.number}`} subtitle={inc.title}>
      <div className="space-y-4">
        {inc.summary && <p className="text-sm text-dim">{inc.summary}</p>}
        {closed ? (
          <p className="text-sm text-green-400">This incident is already resolved. Nothing to do.</p>
        ) : done ? (
          <p className="text-sm text-green-400">Acknowledged. Thanks, {page.user.name.split(" ")[0]}.</p>
        ) : (
          <AckButton token={token} name={page.user.name} />
        )}
        <Link href={`/incidents/${inc.id}`} className="btn btn-ghost w-full justify-center">
          Open the incident room
        </Link>
      </div>
    </AuthShell>
  );
}
