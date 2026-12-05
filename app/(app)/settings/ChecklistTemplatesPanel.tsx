"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/lib/client";

interface Template {
  severity: string;
  label: string;
  name: string;
  items: string[];
}

// Edit the response checklist that new incidents of each severity start with.
export default function ChecklistTemplatesPanel({ templates }: { templates: Template[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function start(t: Template) {
    setEditing(t.severity);
    setName(t.name);
    setText(t.items.join("\n"));
    setError("");
  }

  async function save(severity: string) {
    setBusy(true);
    const res = await callApi("PUT", `/api/checklist-templates/${severity}`, {
      name,
      items: text.split("\n").map((l) => l.trim()).filter(Boolean),
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setEditing(null);
    router.refresh();
  }

  return (
    <section className="card p-5 space-y-3">
      <div className="flex items-center gap-3">
        <span className="text-2xl">📋</span>
        <div>
          <h2 className="font-semibold">Response checklists</h2>
          <p className="text-dim text-sm">The steps every new incident of a severity starts with.</p>
        </div>
      </div>
      <div className="space-y-2">
        {templates.map((t) => (
          <div key={t.severity} className="rounded-lg border border-line bg-elevated p-3">
            {editing === t.severity ? (
              <div className="space-y-2">
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Checklist name" />
                <textarea
                  className="input min-h-40 font-mono !text-xs"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  aria-label="Checklist items, one per line"
                />
                <p className="text-xs text-dim">One step per line. Incidents already declared keep their current checklist.</p>
                {error && <p className="text-red-400 text-xs" role="alert">{error}</p>}
                <div className="flex gap-2">
                  <button className="btn btn-primary !py-1.5 !text-xs" disabled={busy} onClick={() => save(t.severity)}>Save checklist</button>
                  <button className="btn btn-ghost !py-1.5 !text-xs" onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold w-10">{t.label}</span>
                <span className="text-sm flex-1 min-w-0 truncate">{t.name || <span className="text-dim">No checklist</span>}</span>
                <span className="text-xs text-dim">{t.items.length} step{t.items.length === 1 ? "" : "s"}</span>
                <button className="text-xs text-accent hover:underline" onClick={() => start(t)}>Edit</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
