"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function AckButton({ token, name }: { token: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function ack() {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/ack/${token}`, { method: "POST" });
    if (!res.ok) setError("Could not acknowledge — try again, or open the incident room.");
    router.refresh();
    setBusy(false);
  }

  return (
    <div className="space-y-2">
      <p className="text-sm">You are being paged, {name.split(" ")[0]}.</p>
      <button className="btn btn-danger w-full justify-center !py-3 !text-base" onClick={ack} disabled={busy}>
        {busy ? "Acknowledging…" : "Acknowledge"}
      </button>
      {error && <p className="text-red-400 text-sm" role="alert">{error}</p>}
    </div>
  );
}
