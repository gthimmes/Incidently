"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function SetupForm({ needsToken }: { needsToken: boolean }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: "", email: "", password: "", setupToken: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/auth/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Setup failed");
      setBusy(false);
      return;
    }
    router.replace("/");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="name" className="block text-sm font-medium mb-1.5">Your name</label>
        <input id="name" className="input" value={form.name} onChange={set("name")} required autoFocus />
      </div>
      <div>
        <label htmlFor="email" className="block text-sm font-medium mb-1.5">Work email</label>
        <input id="email" type="email" className="input" autoComplete="username" value={form.email} onChange={set("email")} required />
      </div>
      <div>
        <label htmlFor="password" className="block text-sm font-medium mb-1.5">Password</label>
        <input id="password" type="password" className="input" autoComplete="new-password" minLength={10} value={form.password} onChange={set("password")} required />
        <p className="text-xs text-dim mt-1">At least 10 characters.</p>
      </div>
      {needsToken && (
        <div>
          <label htmlFor="setupToken" className="block text-sm font-medium mb-1.5">Setup token</label>
          <input id="setupToken" className="input font-mono" value={form.setupToken} onChange={set("setupToken")} required />
          <p className="text-xs text-dim mt-1">The SETUP_TOKEN value from this deployment&apos;s environment.</p>
        </div>
      )}
      {error && <p className="text-red-400 text-sm" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary w-full justify-center" disabled={busy}>
        {busy ? "Creating…" : "Create admin account"}
      </button>
    </form>
  );
}
