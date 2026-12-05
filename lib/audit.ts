// Configuration audit trail. Never throws: a failed audit write must not
// fail the change it describes.

import { prisma } from "./db";

export async function audit(
  actor: { id: string; name: string } | null,
  action: string,
  target?: string | null,
  detail?: string | null,
): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: actor?.id ?? null,
        actorName: actor?.name ?? "system",
        action,
        target: target ?? null,
        detail: detail?.slice(0, 1000) ?? null,
      },
    });
  } catch (e) {
    console.error("[incidently] audit write failed:", e);
  }
}
