"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/lib/client";

interface LevelValue {
  delayMinutes: number;
  targets: string[]; // "user:<id>" | "schedule:<id>"
}

interface PolicyValue {
  id: string;
  name: string;
  description: string;
  repeatCount: number;
  levels: LevelValue[];
}

// Create an escalation policy (no `policy` prop) or edit one: who is paged
// at each level and how long to wait before moving to the next.
export default function PolicyEditor({
  users,
  schedules,
  policy,
}: {
  users: { id: string; name: string }[];
  schedules: { id: string; name: string }[];
  policy?: PolicyValue;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(policy?.name ?? "");
  const [description, setDescription] = useState(policy?.description ?? "");
  const [repeatCount, setRepeatCount] = useState(String(policy?.repeatCount ?? 1));
  const [levels, setLevels] = useState<LevelValue[]>(policy?.levels ?? [{ delayMinutes: 5, targets: [] }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const label = (t: string) => {
    const [kind, id] = t.split(":");
    return kind === "user"
      ? (users.find((u) => u.id === id)?.name ?? "(deactivated user)")
      : `On call: ${schedules.find((s) => s.id === id)?.name ?? "(deleted schedule)"}`;
  };

  const setLevel = (i: number, patch: Partial<LevelValue>) =>
    setLevels(levels.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const body = {
      name,
      description,
      repeatCount: Number(repeatCount),
      levels: levels.map((l) => ({
        delayMinutes: Number(l.delayMinutes),
        targets: l.targets.map((t) => {
          const [kind, id] = t.split(":");
          return kind === "user" ? { userId: id } : { scheduleId: id };
        }),
      })),
    };
    const res = policy
      ? await callApi("PUT", `/api/policies/${policy.id}`, body)
      : await callApi("POST", "/api/policies", body);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setOpen(false);
    if (!policy) {
      setName("");
      setDescription("");
      setLevels([{ delayMinutes: 5, targets: [] }]);
    }
    router.refresh();
  }

  async function remove() {
    if (!policy) return;
    setBusy(true);
    setError("");
    const res = await callApi("DELETE", `/api/policies/${policy.id}`);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    router.refresh();
  }

  if (!open) {
    return (
      <button className={policy ? "text-xs text-accent hover:underline" : "btn btn-primary"} onClick={() => setOpen(true)}>
        {policy ? "Edit policy" : "+ New policy"}
      </button>
    );
  }

  return (
    <form onSubmit={save} className={`space-y-3 animate-in ${policy ? "" : "card p-4 w-[34rem]"}`}>
      <div className="grid grid-cols-3 gap-3">
        <label className="text-xs text-dim col-span-2">
          Name
          <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className="text-xs text-dim" title="How many times to run through all levels before giving up">
          Run through levels
          <select className="input mt-1" value={repeatCount} onChange={(e) => setRepeatCount(e.target.value)}>
            {["1", "2", "3", "5"].map((n) => (
              <option key={n} value={n}>{n === "1" ? "once" : `${n} times`}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="text-xs text-dim block">
        Description
        <input className="input mt-1" value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>

      <div className="space-y-2">
        {levels.map((level, i) => {
          const options = [
            ...schedules.map((s) => ({ value: `schedule:${s.id}`, text: `On call: ${s.name}` })),
            ...users.map((u) => ({ value: `user:${u.id}`, text: u.name })),
          ].filter((o) => !level.targets.includes(o.value));
          return (
            <div key={i} className="rounded-lg border border-line bg-elevated p-3 space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-accent">LEVEL {i + 1}</span>
                <span className="text-xs text-dim ml-auto">if nobody acknowledges within</span>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  className="input !w-16 !py-1 !text-xs"
                  value={level.delayMinutes}
                  onChange={(e) => setLevel(i, { delayMinutes: Number(e.target.value) })}
                  aria-label={`Level ${i + 1} delay in minutes`}
                />
                <span className="text-xs text-dim">
                  min, {i === levels.length - 1 ? (Number(repeatCount) > 1 ? "start over" : "give up") : `go to level ${i + 2}`}
                </span>
                {levels.length > 1 && (
                  <button type="button" className="text-dim hover:text-red-400 text-xs px-1" onClick={() => setLevels(levels.filter((_, j) => j !== i))} aria-label={`Remove level ${i + 1}`}>✕</button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {level.targets.map((t) => (
                  <span key={t} className="text-xs rounded-full bg-panel border border-line px-2 py-0.5 flex items-center gap-1.5">
                    {label(t)}
                    <button type="button" className="text-dim hover:text-red-400" onClick={() => setLevel(i, { targets: level.targets.filter((x) => x !== t) })} aria-label={`Remove ${label(t)}`}>✕</button>
                  </span>
                ))}
                {level.targets.length === 0 && <span className="text-xs text-yellow-400">Nobody to page yet</span>}
              </div>
              {options.length > 0 && (
                <select
                  className="input !text-xs"
                  value=""
                  onChange={(e) => e.target.value && setLevel(i, { targets: [...level.targets, e.target.value] })}
                  aria-label={`Add target to level ${i + 1}`}
                >
                  <option value="">+ Page a schedule or person…</option>
                  {options.map((o) => (
                    <option key={o.value} value={o.value}>{o.text}</option>
                  ))}
                </select>
              )}
            </div>
          );
        })}
        {levels.length < 10 && (
          <button type="button" className="text-xs text-accent hover:underline" onClick={() => setLevels([...levels, { delayMinutes: 10, targets: [] }])}>
            + Add level
          </button>
        )}
      </div>

      {error && <p className="text-red-400 text-xs" role="alert">{error}</p>}
      <div className="flex items-center gap-2">
        <button className="btn btn-primary !py-1.5 !text-xs" disabled={busy}>{policy ? "Save policy" : "Create policy"}</button>
        <button type="button" className="btn btn-ghost !py-1.5 !text-xs" onClick={() => setOpen(false)}>Cancel</button>
        {policy && (
          <button type="button" className="ml-auto text-xs text-red-400 hover:underline" disabled={busy} onClick={remove}>
            Delete policy
          </button>
        )}
      </div>
    </form>
  );
}
