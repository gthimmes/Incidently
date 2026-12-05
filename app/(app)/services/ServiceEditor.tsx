"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/lib/client";

interface ServiceValue {
  id: string;
  name: string;
  slug: string;
  description: string;
  ownerTeam: string;
  tier: number;
  escalationPolicyId: string;
}

// Create a service (no `service` prop) or edit one. Admin only.
export default function ServiceEditor({
  policies,
  service,
}: {
  policies: { id: string; name: string }[];
  service?: ServiceValue;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: service?.name ?? "",
    slug: service?.slug ?? "",
    description: service?.description ?? "",
    ownerTeam: service?.ownerTeam ?? "",
    tier: String(service?.tier ?? 2),
    escalationPolicyId: service?.escalationPolicyId ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const body = { ...form, tier: Number(form.tier), slug: form.slug || undefined };
    const res = service
      ? await callApi("PATCH", `/api/services/${service.id}`, body)
      : await callApi("POST", "/api/services", body);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setOpen(false);
    if (!service) setForm({ name: "", slug: "", description: "", ownerTeam: "", tier: "2", escalationPolicyId: "" });
    router.refresh();
  }

  async function remove() {
    if (!service) return;
    setBusy(true);
    setError("");
    const res = await callApi("DELETE", `/api/services/${service.id}`);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    router.refresh();
  }

  if (!open) {
    return (
      <button className={service ? "text-xs text-accent hover:underline" : "btn btn-primary"} onClick={() => setOpen(true)}>
        {service ? "Edit service" : "+ New service"}
      </button>
    );
  }

  return (
    <form onSubmit={save} className={`space-y-3 animate-in ${service ? "" : "card p-4"}`}>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs text-dim">
          Name
          <input className="input mt-1" value={form.name} onChange={set("name")} required />
        </label>
        <label className="text-xs text-dim" title="Used by monitoring tools and the API to refer to this service">
          Slug (for alerts and the API)
          <input className="input mt-1 font-mono" placeholder="generated from the name" value={form.slug} onChange={set("slug")} />
        </label>
      </div>
      <label className="text-xs text-dim block">
        Description
        <input className="input mt-1" value={form.description} onChange={set("description")} />
      </label>
      <div className="grid grid-cols-3 gap-3">
        <label className="text-xs text-dim">
          Tier
          <select className="input mt-1" value={form.tier} onChange={set("tier")}>
            <option value="1">1 · Critical</option>
            <option value="2">2 · Important</option>
            <option value="3">3 · Supporting</option>
          </select>
        </label>
        <label className="text-xs text-dim">
          Owning team
          <input className="input mt-1" value={form.ownerTeam} onChange={set("ownerTeam")} />
        </label>
        <label className="text-xs text-dim">
          Escalation policy
          <select className="input mt-1" value={form.escalationPolicyId} onChange={set("escalationPolicyId")}>
            <option value="">None (use the default)</option>
            {policies.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
      </div>
      {error && <p className="text-red-400 text-xs" role="alert">{error}</p>}
      <div className="flex items-center gap-2">
        <button className="btn btn-primary !py-1.5 !text-xs" disabled={busy}>{service ? "Save service" : "Create service"}</button>
        <button type="button" className="btn btn-ghost !py-1.5 !text-xs" onClick={() => setOpen(false)}>Cancel</button>
        {service && (
          <button type="button" className="ml-auto text-xs text-red-400 hover:underline" disabled={busy} onClick={remove}>
            Delete service
          </button>
        )}
      </div>
    </form>
  );
}
