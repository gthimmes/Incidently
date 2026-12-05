"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SEVERITIES } from "@/lib/constants";

interface Props {
  services: { id: string; name: string; tier: number }[];
  hasDefaultPolicy: boolean;
}

export default function DeclareForm({ services, hasDefaultPolicy }: Props) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [severity, setSeverity] = useState("sev2");
  const [serviceId, setServiceId] = useState("");
  const [visibility, setVisibility] = useState("public");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    setError("");
    const res = await fetch("/api/incidents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        summary: summary.trim() || undefined,
        severity,
        serviceId: serviceId || undefined,
        visibility,
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Failed to declare incident");
      setSubmitting(false);
      return;
    }
    const incident = await res.json();
    router.push(`/incidents/${incident.id}`);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="card p-6 space-y-5">
      <div>
        <label className="block text-sm font-medium mb-1.5">What&apos;s happening? *</label>
        <input
          className="input"
          placeholder="e.g. Elevated error rates on checkout API"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          autoFocus
          required
        />
      </div>

      <div>
        <label className="block text-sm font-medium mb-1.5">Summary</label>
        <textarea
          className="input min-h-20"
          placeholder="What do we know so far? Customer impact? First signals?"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
        />
      </div>

      <div>
        <label className="block text-sm font-medium mb-1.5">Severity *</label>
        <div className="grid grid-cols-5 gap-2">
          {Object.entries(SEVERITIES).map(([key, sev]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSeverity(key)}
              className={`rounded-lg border p-3 text-left transition-all ${
                severity === key ? "bg-elevated" : "border-line hover:border-[#35496b]"
              }`}
              style={severity === key ? { borderColor: sev.color, boxShadow: `0 0 0 1px ${sev.color}` } : undefined}
            >
              <span className="font-bold text-sm" style={{ color: sev.color }}>{sev.label}</span>
              <span className="block text-[11px] text-dim mt-0.5 leading-tight">{sev.description}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium mb-1.5">Affected service</label>
          <select className="input" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            <option value="">— none / unknown —</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>{s.name} (Tier {s.tier})</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium mb-1.5">Visibility</label>
          <select className="input" value={visibility} onChange={(e) => setVisibility(e.target.value)}>
            <option value="public">Public — shown on the status page</option>
            <option value="internal">Internal — hidden from the status page</option>
          </select>
        </div>
      </div>

      {!serviceId && !hasDefaultPolicy && (
        <p className="rounded-lg border border-yellow-500/40 bg-yellow-500/5 p-3 text-xs text-yellow-300">
          Without a service nobody is paged automatically (no default escalation policy is set). You can page
          people from the incident room.
        </p>
      )}

      <div className="rounded-lg bg-elevated border border-line p-3 text-xs text-dim leading-relaxed">
        <span className="font-semibold text-ink">On declare:</span> you become Incident Commander, level 1 of
        the service&apos;s escalation policy is paged instantly (SMS · voice · email), and the service is
        marked degraded for SEV0–SEV2.
      </div>

      {error && <p className="text-red-400 text-sm">{error}</p>}

      <div className="flex justify-end gap-3">
        <button type="button" className="btn btn-ghost" onClick={() => router.back()}>Cancel</button>
        <button type="submit" className="btn btn-danger" disabled={submitting || !title.trim()}>
          {submitting ? "Declaring…" : "Declare incident"}
        </button>
      </div>
    </form>
  );
}
