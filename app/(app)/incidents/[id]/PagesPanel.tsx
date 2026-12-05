"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, TimeAgo } from "@/components/ui";
import { callApi } from "@/lib/client";

interface PageRow {
  id: string;
  level: number;
  status: string;
  sentAt: Date | string;
  ackedAt: Date | string | null;
  ackedVia: string | null;
  user: { name: string; avatarColor: string };
}

const PAGE_STATUS: Record<string, { label: string; color: string }> = {
  pending: { label: "Awaiting ack", color: "#f97316" },
  acknowledged: { label: "Acknowledged", color: "#22c55e" },
  timed_out: { label: "Timed out", color: "#ef4444" },
  resolved: { label: "Closed", color: "#64748b" },
};

const VIA: Record<string, string> = { sms: "by SMS", voice: "by phone", link: "via link", app: "in app" };

export default function PagesPanel({
  incidentId,
  pages,
  users,
  disabled,
  canEdit,
}: {
  incidentId: string;
  pages: PageRow[];
  users: { id: string; name: string }[];
  disabled: boolean;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function ack(pageId: string) {
    setBusy(true);
    setError("");
    const res = await callApi("POST", `/api/pages/${pageId}/ack`);
    if (!res.ok) setError(res.error);
    router.refresh();
    setBusy(false);
  }

  async function pageSomeone(userId: string) {
    if (!userId) return;
    setBusy(true);
    setError("");
    const res = await callApi("POST", `/api/incidents/${incidentId}/pages`, { userId });
    if (!res.ok) setError(res.error);
    router.refresh();
    setBusy(false);
  }

  const interactive = canEdit && !disabled;
  if (pages.length === 0 && !interactive) return null;

  return (
    <section className="card p-4">
      <h3 className="text-xs font-semibold text-dim uppercase tracking-wide mb-3">Pages</h3>
      {pages.length === 0 && (
        <p className="text-xs text-yellow-400 mb-3">Nobody has been paged for this incident.</p>
      )}
      <div className="space-y-2.5">
        {pages.map((p) => {
          const st = PAGE_STATUS[p.status] ?? PAGE_STATUS.pending;
          return (
            <div key={p.id} className="flex items-center gap-2.5">
              <Avatar name={p.user.name} color={p.user.avatarColor} size={24} />
              <div className="flex-1 min-w-0">
                <p className="text-sm truncate">{p.user.name}</p>
                <p className="text-[11px] text-dim">
                  {p.level > 0 ? `L${p.level}` : "Direct"} · <TimeAgo date={p.sentAt} /> ·{" "}
                  <span style={{ color: st.color }}>{st.label}</span>
                  {p.status === "acknowledged" && p.ackedVia && <span> {VIA[p.ackedVia] ?? ""}</span>}
                </p>
              </div>
              {(p.status === "pending" || p.status === "timed_out") && interactive && (
                <button className="btn btn-ghost !py-1 !px-2 !text-xs" disabled={busy} onClick={() => ack(p.id)}>
                  Ack
                </button>
              )}
            </div>
          );
        })}
      </div>
      {interactive && (
        <select
          className="input !text-xs mt-3"
          value=""
          disabled={busy}
          onChange={(e) => pageSomeone(e.target.value)}
          aria-label="Page someone"
        >
          <option value="">+ Page someone…</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </select>
      )}
      {error && <p className="text-red-400 text-xs mt-2" role="alert">{error}</p>}
    </section>
  );
}
