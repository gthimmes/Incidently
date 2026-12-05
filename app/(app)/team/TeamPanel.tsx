"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, TimeAgo } from "@/components/ui";
import { callApi } from "@/lib/client";

interface Member {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  active: boolean;
  avatarColor: string;
  timezone: string;
  canSignIn: boolean;
  lastLoginAt: string | null;
  onCallFor: string[];
}

interface Props {
  isAdmin: boolean;
  meId: string;
  emailLive: boolean;
  origin: string;
  roles: { key: string; label: string; description: string }[];
  users: Member[];
}

export default function TeamPanel({ isAdmin, meId, emailLive, origin, roles, users }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", role: "responder" });
  const [link, setLink] = useState<{ who: string; url: string; emailed: boolean } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [edit, setEdit] = useState({ name: "", phone: "" });

  const absolute = (path: string) =>
    path.startsWith("http") ? path : `${origin || (typeof window !== "undefined" ? window.location.origin : "")}${path}`;

  async function run<T>(fn: () => Promise<{ ok: boolean; error: string; data: T }>): Promise<T | null> {
    setBusy(true);
    setError("");
    const res = await fn();
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return null;
    }
    router.refresh();
    return res.data;
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const data = await run(() =>
      callApi<{ inviteLink: string | null; inviteEmailed: boolean }>("POST", "/api/users", form),
    );
    if (!data) return;
    if (data.inviteLink) setLink({ who: form.name, url: absolute(data.inviteLink), emailed: data.inviteEmailed });
    setForm({ name: "", email: "", phone: "", role: "responder" });
    setAdding(false);
  }

  async function sendLink(u: Member) {
    const data = await run(() => callApi<{ link: string; emailed: boolean }>("POST", `/api/users/${u.id}/invite`));
    if (data) setLink({ who: u.name, url: absolute(data.link), emailed: data.emailed });
  }

  const patch = (u: Member, body: Record<string, unknown>) => run(() => callApi("PATCH", `/api/users/${u.id}`, body));

  async function saveEdit(u: Member) {
    if (await patch(u, { name: edit.name, phone: edit.phone })) setEditing(null);
  }

  return (
    <div className="space-y-4">
      {isAdmin && (
        <div className="flex items-center gap-3">
          {!adding && (
            <button className="btn btn-primary" onClick={() => setAdding(true)}>
              + Add person
            </button>
          )}
          <p className="text-xs text-dim">
            {emailLive
              ? "New people are emailed a link to set their password."
              : "Email is not configured, so you will get a link to pass on yourself."}
          </p>
        </div>
      )}

      {adding && (
        <form onSubmit={add} className="card p-4 grid grid-cols-5 gap-3 items-end animate-in">
          <label className="text-xs text-dim col-span-1">
            Name
            <input className="input mt-1" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus />
          </label>
          <label className="text-xs text-dim col-span-1">
            Email
            <input type="email" className="input mt-1" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </label>
          <label className="text-xs text-dim col-span-1">
            Mobile (for SMS / calls)
            <input className="input mt-1" placeholder="+13035550100" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </label>
          <label className="text-xs text-dim col-span-1">
            Role
            <select className="input mt-1" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {roles.map((r) => (
                <option key={r.key} value={r.key}>{r.label}</option>
              ))}
            </select>
          </label>
          <div className="flex gap-2">
            <button className="btn btn-primary" disabled={busy}>Add</button>
            <button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      )}

      {error && <p className="text-red-400 text-sm" role="alert">{error}</p>}

      {link && (
        <div className="card p-4 border-accent/50 space-y-2 animate-in" data-testid="invite-link">
          <p className="text-sm">
            {link.emailed
              ? `A set-password link was emailed to ${link.who}. You can also share it directly:`
              : `Send this one-time link to ${link.who} so they can set their password:`}
          </p>
          <div className="flex gap-2">
            <input className="input font-mono !text-xs" readOnly value={link.url} onFocus={(e) => e.target.select()} />
            <button className="btn btn-ghost" onClick={() => navigator.clipboard?.writeText(link.url)}>Copy</button>
            <button className="btn btn-ghost" onClick={() => setLink(null)}>Done</button>
          </div>
          <p className="text-xs text-dim">It works once and will not be shown again.</p>
        </div>
      )}

      <div className="card divide-y divide-line">
        {users.map((u) => (
          <div key={u.id} className={`px-4 py-3 flex items-center gap-3 ${u.active ? "" : "opacity-50"}`}>
            <Avatar name={u.name} color={u.avatarColor} size={34} />
            <div className="min-w-0 flex-1">
              {editing === u.id ? (
                <div className="flex gap-2">
                  <input className="input !py-1 !text-sm" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} aria-label="Name" />
                  <input className="input !py-1 !text-sm" placeholder="+13035550100" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} aria-label="Mobile" />
                  <button className="btn btn-primary !py-1 !text-xs" disabled={busy} onClick={() => saveEdit(u)}>Save</button>
                  <button className="btn btn-ghost !py-1 !text-xs" onClick={() => setEditing(null)}>Cancel</button>
                </div>
              ) : (
                <>
                  <p className="text-sm font-medium flex items-center gap-2 flex-wrap">
                    {u.name}
                    {u.id === meId && <span className="text-[10px] text-dim">(you)</span>}
                    {u.onCallFor.map((s) => (
                      <span key={s} className="text-[10px] px-1.5 py-0.5 rounded-full bg-green-500/15 text-green-400">
                        on call · {s}
                      </span>
                    ))}
                    {!u.active && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-elevated text-dim">deactivated</span>}
                    {u.active && !u.canSignIn && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-yellow-500/15 text-yellow-400" title="No password set yet">
                        invite pending
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-dim truncate">
                    {u.email} · {u.phone ?? <span className="text-yellow-400">no phone — email pages only</span>}
                    {u.lastLoginAt && (
                      <>
                        {" "}· last sign-in <TimeAgo date={u.lastLoginAt} />
                      </>
                    )}
                  </p>
                </>
              )}
            </div>

            {isAdmin ? (
              <div className="flex items-center gap-2 shrink-0">
                <select
                  className="input !w-32 !py-1 !text-xs"
                  value={u.role}
                  disabled={busy || !u.active}
                  onChange={(e) => patch(u, { role: e.target.value })}
                  aria-label={`Role for ${u.name}`}
                >
                  {roles.map((r) => (
                    <option key={r.key} value={r.key}>{r.label}</option>
                  ))}
                </select>
                {u.active && editing !== u.id && (
                  <>
                    <button
                      className="btn btn-ghost !py-1 !text-xs"
                      onClick={() => {
                        setEditing(u.id);
                        setEdit({ name: u.name, phone: u.phone ?? "" });
                      }}
                    >
                      Edit
                    </button>
                    <button className="btn btn-ghost !py-1 !text-xs" disabled={busy} onClick={() => sendLink(u)}>
                      {u.canSignIn ? "Reset link" : "Invite link"}
                    </button>
                  </>
                )}
                {u.id !== meId && (
                  <button className="btn btn-ghost !py-1 !text-xs" disabled={busy} onClick={() => patch(u, { active: !u.active })}>
                    {u.active ? "Deactivate" : "Reactivate"}
                  </button>
                )}
              </div>
            ) : (
              <span className="text-xs text-dim capitalize shrink-0">{u.role}</span>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-3">
        {roles.map((r) => (
          <div key={r.key} className="rounded-lg border border-line bg-elevated p-3">
            <p className="text-sm font-medium">{r.label}</p>
            <p className="text-xs text-dim mt-0.5">{r.description}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
