"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { INCIDENT_STATUSES, STATUS_ORDER, SEVERITIES } from "@/lib/constants";
import { callApi } from "@/lib/client";

interface Props {
  incident: {
    id: string;
    status: string;
    severity: string;
    title: string;
    summary: string;
    visibility: string;
    serviceId: string;
  };
  services: { id: string; name: string }[];
  canEdit: boolean;
}

export default function IncidentControls({ incident, services, canEdit }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    title: incident.title,
    summary: incident.summary,
    visibility: incident.visibility,
    serviceId: incident.serviceId,
  });
  const resolved = incident.status === "resolved";
  const locked = busy || !canEdit;

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    const res = await callApi("PATCH", `/api/incidents/${incident.id}`, body);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return false;
    }
    router.refresh();
    return true;
  }

  async function escalate() {
    setBusy(true);
    setError("");
    const res = await callApi("POST", `/api/incidents/${incident.id}/escalate`);
    setBusy(false);
    if (!res.ok) setError(res.error);
    router.refresh();
  }

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    if (await patch(form)) setEditing(false);
  }

  return (
    <div className="space-y-3">
      <div className="card p-4 flex items-center gap-6 flex-wrap">
        {/* status stepper */}
        <div className="flex items-center">
          {STATUS_ORDER.map((key, i) => {
            const st = INCIDENT_STATUSES[key];
            const currentIdx = STATUS_ORDER.indexOf(incident.status as (typeof STATUS_ORDER)[number]);
            const isCurrent = key === incident.status;
            const isPast = i < currentIdx;
            return (
              <div key={key} className="flex items-center">
                {i > 0 && <div className={`w-6 h-px ${isPast || isCurrent ? "bg-accent" : "bg-line"}`} />}
                <button
                  disabled={locked || resolved || isCurrent}
                  onClick={() => patch({ status: key })}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all disabled:cursor-default ${
                    isCurrent
                      ? "text-white shadow-md"
                      : isPast
                        ? "text-dim"
                        : "text-dim hover:text-ink border border-line hover:border-[#35496b] cursor-pointer"
                  }`}
                  style={isCurrent ? { background: st.color } : undefined}
                  title={st.description}
                >
                  {st.label}
                </button>
              </div>
            );
          })}
        </div>

        <div className="h-6 w-px bg-line" />

        {/* severity selector */}
        <label className="flex items-center gap-2 text-sm text-dim">
          Severity
          <select
            className="input !w-auto !py-1"
            value={incident.severity}
            disabled={locked || resolved}
            onChange={(e) => patch({ severity: e.target.value })}
          >
            {Object.entries(SEVERITIES).map(([key, sev]) => (
              <option key={key} value={key}>{sev.label} — {sev.name}</option>
            ))}
          </select>
        </label>

        <span
          className={`text-xs px-2 py-0.5 rounded-full ${
            incident.visibility === "internal" ? "bg-elevated text-dim border border-line" : "bg-blue-500/15 text-blue-300"
          }`}
          title={
            incident.visibility === "internal"
              ? "Hidden from the public status page"
              : "Shown on the public status page"
          }
        >
          {incident.visibility === "internal" ? "Internal" : "Public"}
        </span>

        <div className="flex-1" />

        {canEdit && !editing && (
          <button className="btn btn-ghost" onClick={() => setEditing(true)} disabled={busy}>
            Edit details
          </button>
        )}
        {canEdit && !resolved && (
          <>
            <button className="btn btn-ghost" onClick={escalate} disabled={busy}>
              ⚡ Escalate
            </button>
            <button className="btn btn-success" onClick={() => patch({ status: "resolved" })} disabled={busy}>
              ✓ Resolve
            </button>
          </>
        )}
        {resolved && (
          <>
            <span className="text-green-400 text-sm font-medium">Resolved — nice work.</span>
            {canEdit && (
              <button className="btn btn-ghost" onClick={() => patch({ status: "investigating" })} disabled={busy}>
                Reopen
              </button>
            )}
          </>
        )}
      </div>

      {error && (
        <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300" role="alert">
          {error}
        </p>
      )}

      {editing && (
        <form onSubmit={saveDetails} className="card p-4 space-y-3 animate-in">
          <label className="text-xs text-dim block">
            Title
            <input className="input mt-1" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          </label>
          <label className="text-xs text-dim block">
            Summary
            <textarea className="input mt-1 min-h-16" value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-dim">
              Affected service
              <select className="input mt-1" value={form.serviceId} onChange={(e) => setForm({ ...form, serviceId: e.target.value })}>
                <option value="">— none / unknown —</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-dim">
              Visibility
              <select className="input mt-1" value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value })}>
                <option value="public">Public — shown on the status page</option>
                <option value="internal">Internal — hidden from the status page</option>
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            <button className="btn btn-primary" disabled={busy}>Save details</button>
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}
