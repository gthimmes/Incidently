import type { ReadinessCheck } from "@/lib/ops";

const STYLE: Record<ReadinessCheck["status"], { dot: string; label: string; text: string }> = {
  ok: { dot: "bg-green-500", label: "Ready", text: "text-green-400" },
  warn: { dot: "bg-yellow-500", label: "Check", text: "text-yellow-400" },
  fail: { dot: "bg-red-500", label: "Not ready", text: "text-red-400" },
};

// What is and is not hooked up on this deployment, in one place.
export default function ReadinessPanel({ checks }: { checks: ReadinessCheck[] }) {
  const failing = checks.filter((c) => c.status === "fail").length;
  const warnings = checks.filter((c) => c.status === "warn").length;
  return (
    <section className="card p-5 space-y-3" data-testid="readiness">
      <div className="flex items-center gap-3">
        <span className="text-2xl">🩺</span>
        <div>
          <h2 className="font-semibold">System readiness</h2>
          <p className="text-dim text-sm">Whether this deployment can actually reach people during an incident.</p>
        </div>
        <span
          className={`ml-auto px-2.5 py-1 rounded-full text-xs font-medium ${
            failing ? "bg-red-500/15 text-red-400" : warnings ? "bg-yellow-500/15 text-yellow-400" : "bg-green-500/15 text-green-400"
          }`}
        >
          {failing ? `${failing} not ready` : warnings ? `${warnings} to check` : "All ready"}
        </span>
      </div>
      <ul className="divide-y divide-line rounded-lg border border-line bg-elevated">
        {checks.map((c) => {
          const s = STYLE[c.status];
          return (
            <li key={c.id} className="px-4 py-2.5 flex items-start gap-3">
              <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${s.dot}`} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{c.label}</p>
                <p className="text-xs text-dim mt-0.5">{c.detail}</p>
              </div>
              <span className={`text-xs font-medium shrink-0 ${s.text}`}>{s.label}</span>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-dim">
        Providers are configured with environment variables — see <code className="font-mono">.env.example</code> and{" "}
        <code className="font-mono">docs/DEPLOYMENT.md</code>.
      </p>
    </section>
  );
}
