"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface MyPage {
  id: string;
  incidentId: string;
  number: number;
  title: string;
  severity: string;
}

// "You are being paged" — shown on every screen until acknowledged.
export default function PagingBanner({ pages }: { pages: MyPage[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (pages.length === 0) return null;

  async function ack(id: string) {
    setBusy(true);
    await fetch(`/api/pages/${id}/ack`, { method: "POST" });
    router.refresh();
    setBusy(false);
  }

  return (
    <div className="mb-4 space-y-2" data-testid="paging-banner">
      {pages.map((p) => (
        <div
          key={p.id}
          className="flex items-center gap-3 rounded-lg border border-red-500/50 bg-red-500/10 px-4 py-3 pulse-live"
        >
          <span className="text-lg">📟</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-red-300">You are being paged</p>
            <Link href={`/incidents/${p.incidentId}`} className="block truncate text-sm hover:underline">
              <span className="font-mono text-dim">{p.severity.toUpperCase()} INC-{p.number}</span> {p.title}
            </Link>
          </div>
          <button className="btn btn-danger" disabled={busy} onClick={() => ack(p.id)}>
            Acknowledge
          </button>
        </div>
      ))}
    </div>
  );
}
