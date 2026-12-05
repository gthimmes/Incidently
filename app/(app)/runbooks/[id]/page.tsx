import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import RunbookEditor from "../RunbookEditor";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function RunbookPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  const canEdit = me.role !== "observer";
  const { id } = await params;
  const services = await prisma.service.findMany({ orderBy: { name: "asc" } });

  if (id === "new") {
    if (!canEdit) redirect("/runbooks");
    return (
      <RunbookEditor
        runbook={{ id: null, title: "", content: "", serviceId: "" }}
        services={services}
        canEdit={canEdit}
      />
    );
  }

  const rb = await prisma.runbook.findUnique({ where: { id } });
  if (!rb) notFound();
  return (
    <RunbookEditor
      runbook={{ id: rb.id, title: rb.title, content: rb.content, serviceId: rb.serviceId ?? "" }}
      services={services}
      canEdit={canEdit}
    />
  );
}
