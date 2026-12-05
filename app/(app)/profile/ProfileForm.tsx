"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/lib/client";

export default function ProfileForm({
  initial,
  hasPassword,
}: {
  initial: { name: string; email: string; phone: string; timezone: string };
  hasPassword: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string; where: "details" | "password" } | null>(null);

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await callApi("PATCH", "/api/profile", { name: form.name, phone: form.phone, timezone: form.timezone });
    setBusy(false);
    setMessage({ kind: res.ok ? "ok" : "error", text: res.ok ? "Saved" : res.error, where: "details" });
    if (res.ok) router.refresh();
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    if (pw.newPassword !== pw.confirm) {
      setMessage({ kind: "error", text: "The two new passwords do not match", where: "password" });
      return;
    }
    setBusy(true);
    const res = await callApi("PATCH", "/api/profile", {
      currentPassword: pw.currentPassword,
      newPassword: pw.newPassword,
    });
    setBusy(false);
    setMessage({
      kind: res.ok ? "ok" : "error",
      text: res.ok ? "Password changed. Other devices have been signed out." : res.error,
      where: "password",
    });
    if (res.ok) setPw({ currentPassword: "", newPassword: "", confirm: "" });
  }

  const note = (where: "details" | "password") =>
    message?.where === where && (
      <p className={`text-sm ${message.kind === "ok" ? "text-green-400" : "text-red-400"}`} role="status">
        {message.text}
      </p>
    );

  return (
    <div className="space-y-6">
      <form onSubmit={saveDetails} className="card p-5 space-y-4">
        <h2 className="font-semibold">Contact details</h2>
        <div className="grid grid-cols-2 gap-4">
          <label className="text-sm">
            Name
            <input className="input mt-1.5" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </label>
          <label className="text-sm">
            Email
            <input className="input mt-1.5 opacity-60" value={form.email} readOnly title="Ask an admin to change your email" />
          </label>
          <label className="text-sm">
            Mobile number
            <input className="input mt-1.5" placeholder="+13035550100" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <span className="block text-xs text-dim mt-1">
              International format. Without one you can only be paged by email.
            </span>
          </label>
          <label className="text-sm">
            Time zone
            <input className="input mt-1.5" placeholder="America/Denver" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
          </label>
        </div>
        <div className="flex items-center gap-3">
          <button className="btn btn-primary" disabled={busy}>Save</button>
          {note("details")}
        </div>
      </form>

      <form onSubmit={savePassword} className="card p-5 space-y-4">
        <h2 className="font-semibold">{hasPassword ? "Change password" : "Set a password"}</h2>
        <div className="grid grid-cols-3 gap-4">
          {hasPassword && (
            <label className="text-sm">
              Current password
              <input type="password" className="input mt-1.5" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} required />
            </label>
          )}
          <label className="text-sm">
            New password
            <input type="password" className="input mt-1.5" autoComplete="new-password" minLength={10} value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} required />
          </label>
          <label className="text-sm">
            Repeat new password
            <input type="password" className="input mt-1.5" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required />
          </label>
        </div>
        <div className="flex items-center gap-3">
          <button className="btn btn-primary" disabled={busy}>{hasPassword ? "Change password" : "Set password"}</button>
          {note("password")}
        </div>
      </form>
    </div>
  );
}
