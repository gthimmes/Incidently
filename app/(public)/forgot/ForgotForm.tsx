"use client";

import { useState } from "react";
import Link from "next/link";

export default function ForgotForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    await fetch("/api/auth/forgot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    setSent(true);
    setBusy(false);
  }

  if (sent) {
    return (
      <p className="text-sm text-dim">
        If an account exists for <span className="text-ink">{email}</span>, a reset link is on its way. It is
        valid for 2 hours. <Link href="/login" className="text-accent hover:underline">Back to sign in</Link>
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="email" className="block text-sm font-medium mb-1.5">Email</label>
        <input id="email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
      </div>
      <button type="submit" className="btn btn-primary w-full justify-center" disabled={busy}>
        {busy ? "Sending…" : "Email me a reset link"}
      </button>
      <p className="text-xs text-center">
        <Link href="/login" className="text-accent hover:underline">Back to sign in</Link>
      </p>
    </form>
  );
}
