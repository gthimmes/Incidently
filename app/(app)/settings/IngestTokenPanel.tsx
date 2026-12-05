"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/lib/client";

// The shared secret monitoring tools use to post alerts, with rotation.
export default function IngestTokenPanel({
  token,
  origin,
  fixedByEnv,
}: {
  token: string;
  origin: string;
  fixedByEnv: boolean;
}) {
  const router = useRouter();
  const [shown, setShown] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function rotate() {
    setBusy(true);
    setError("");
    const res = await callApi("POST", "/api/settings/ingest-token");
    setBusy(false);
    setConfirming(false);
    if (!res.ok) return setError(res.error);
    setShown(true);
    router.refresh();
  }

  return (
    <section className="card p-5 space-y-3">
      <div className="flex items-center gap-3">
        <span className="text-2xl">📡</span>
        <div>
          <h2 className="font-semibold">Alert ingestion</h2>
          <p className="text-dim text-sm">Point Datadog, Grafana, CloudWatch or anything that can POST JSON here.</p>
        </div>
      </div>
      <div className="rounded-lg bg-elevated border border-line p-4 text-sm space-y-2">
        <p className="text-xs text-dim">Endpoint</p>
        <code className="block font-mono text-xs break-all">POST {origin || ""}/api/ingest</code>
        <p className="text-xs text-dim pt-1">Token (send as <code className="font-mono">Authorization: Bearer …</code>)</p>
        <div className="flex items-center gap-2">
          <code className="font-mono text-xs break-all flex-1">{shown ? token : `${token.slice(0, 8)}${"•".repeat(20)}`}</code>
          <button className="btn btn-ghost !py-1 !text-xs" onClick={() => setShown(!shown)}>{shown ? "Hide" : "Reveal"}</button>
          {!fixedByEnv &&
            (confirming ? (
              <>
                <button className="btn btn-danger !py-1 !text-xs" disabled={busy} onClick={rotate}>Yes, replace it</button>
                <button className="btn btn-ghost !py-1 !text-xs" onClick={() => setConfirming(false)}>Cancel</button>
              </>
            ) : (
              <button className="btn btn-ghost !py-1 !text-xs" onClick={() => setConfirming(true)}>Rotate</button>
            ))}
        </div>
        {confirming && (
          <p className="text-xs text-yellow-400">
            The current token stops working immediately. Every monitoring tool that sends alerts must be updated.
          </p>
        )}
        {fixedByEnv && <p className="text-xs text-dim">Set by the INGEST_TOKEN environment variable; change it there.</p>}
        {error && <p className="text-red-400 text-xs" role="alert">{error}</p>}
      </div>
    </section>
  );
}
