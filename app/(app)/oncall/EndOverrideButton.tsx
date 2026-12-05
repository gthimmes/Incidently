"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/lib/client";

export default function EndOverrideButton({ shiftId, label = "End override" }: { shiftId: string; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function end() {
    setBusy(true);
    await callApi("DELETE", `/api/shifts/${shiftId}`);
    router.refresh();
    setBusy(false);
  }

  return (
    <button className="text-[11px] text-accent hover:underline disabled:opacity-50" disabled={busy} onClick={end}>
      {label}
    </button>
  );
}
