"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/lib/client";

interface ScheduleValue {
  id: string;
  name: string;
  description: string;
  rotationDays: number;
  memberIds: string[];
}

// Create a schedule (no `schedule` prop) or edit an existing one: name,
// rotation length, and the ordered list of people who take turns.
export default function ScheduleEditor({
  users,
  schedule,
}: {
  users: { id: string; name: string }[];
  schedule?: ScheduleValue;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(schedule?.name ?? "");
  const [description, setDescription] = useState(schedule?.description ?? "");
  const [rotationDays, setRotationDays] = useState(String(schedule?.rotationDays ?? 7));
  const [memberIds, setMemberIds] = useState<string[]>(schedule?.memberIds ?? []);
  const [restart, setRestart] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? "(deactivated user)";
  const available = users.filter((u) => !memberIds.includes(u.id));

  function move(i: number, delta: number) {
    const next = [...memberIds];
    const j = i + delta;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setMemberIds(next);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const body = {
      name,
      description,
      rotationDays: Number(rotationDays),
      memberIds: memberIds.filter((id) => users.some((u) => u.id === id)),
      ...(restart || !schedule ? { rotationStart: new Date().toISOString() } : {}),
    };
    const res = schedule
      ? await callApi("PUT", `/api/schedules/${schedule.id}`, body)
      : await callApi("POST", "/api/schedules", body);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setOpen(false);
    if (!schedule) {
      setName("");
      setDescription("");
      setMemberIds([]);
    }
    router.refresh();
  }

  async function remove() {
    if (!schedule) return;
    setBusy(true);
    setError("");
    const res = await callApi("DELETE", `/api/schedules/${schedule.id}`);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    router.refresh();
  }

  if (!open) {
    return (
      <button className={schedule ? "text-xs text-accent hover:underline" : "btn btn-primary"} onClick={() => setOpen(true)}>
        {schedule ? "Edit schedule" : "+ New schedule"}
      </button>
    );
  }

  return (
    <form onSubmit={save} className={`space-y-3 animate-in ${schedule ? "" : "card p-4 w-[28rem]"}`}>
      <div className="grid grid-cols-3 gap-3">
        <label className="text-xs text-dim col-span-2">
          Name
          <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className="text-xs text-dim">
          Hand off every
          <select className="input mt-1" value={rotationDays} onChange={(e) => setRotationDays(e.target.value)}>
            {["1", "2", "3", "7", "14"].map((d) => (
              <option key={d} value={d}>{d === "1" ? "day" : `${d} days`}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="text-xs text-dim block">
        Description
        <input className="input mt-1" value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>

      <div>
        <p className="text-xs text-dim mb-1">Rotation order — each person takes one turn, then it repeats</p>
        <ol className="space-y-1">
          {memberIds.map((id, i) => (
            <li key={id} className="flex items-center gap-2 text-sm rounded-md bg-elevated border border-line px-2.5 py-1.5">
              <span className="text-dim text-xs w-4">{i + 1}.</span>
              <span className="flex-1">{nameOf(id)}</span>
              <button type="button" className="text-dim hover:text-ink text-xs px-1" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${nameOf(id)} up`}>↑</button>
              <button type="button" className="text-dim hover:text-ink text-xs px-1" onClick={() => move(i, 1)} disabled={i === memberIds.length - 1} aria-label={`Move ${nameOf(id)} down`}>↓</button>
              <button type="button" className="text-dim hover:text-red-400 text-xs px-1" onClick={() => setMemberIds(memberIds.filter((m) => m !== id))} aria-label={`Remove ${nameOf(id)}`}>✕</button>
            </li>
          ))}
        </ol>
        {memberIds.length === 0 && <p className="text-xs text-yellow-400">No one in the rotation yet — nobody will be on call.</p>}
        {available.length > 0 && (
          <select
            className="input mt-2 !text-xs"
            value=""
            onChange={(e) => e.target.value && setMemberIds([...memberIds, e.target.value])}
            aria-label="Add person to rotation"
          >
            <option value="">+ Add person to rotation…</option>
            {available.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
        )}
      </div>

      {schedule && (
        <label className="flex items-center gap-2 text-xs text-dim">
          <input type="checkbox" checked={restart} onChange={(e) => setRestart(e.target.checked)} />
          Restart the rotation now, with the first person on call
        </label>
      )}

      {error && <p className="text-red-400 text-xs" role="alert">{error}</p>}
      <div className="flex items-center gap-2">
        <button className="btn btn-primary !py-1.5 !text-xs" disabled={busy}>{schedule ? "Save schedule" : "Create schedule"}</button>
        <button type="button" className="btn btn-ghost !py-1.5 !text-xs" onClick={() => setOpen(false)}>Cancel</button>
        {schedule && (
          <button type="button" className="ml-auto text-xs text-red-400 hover:underline" disabled={busy} onClick={remove}>
            Delete schedule
          </button>
        )}
      </div>
    </form>
  );
}
