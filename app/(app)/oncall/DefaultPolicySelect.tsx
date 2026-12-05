"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { callApi } from "@/lib/client";

export default function DefaultPolicySelect({
  policies,
  value,
  disabled,
}: {
  policies: { id: string; name: string }[];
  value: string;
  disabled: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function change(policyId: string) {
    setBusy(true);
    await callApi("PUT", "/api/settings/default-policy", { policyId });
    router.refresh();
    setBusy(false);
  }

  return (
    <label className="flex items-center gap-2 text-xs text-dim" title="Used when an incident has no service, or its service has no policy">
      Default policy
      <select
        className="input !w-44 !py-1 !text-xs"
        value={value}
        disabled={disabled || busy}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">None — page nobody</option>
        {policies.map((p) => (
          <option key={p.id} value={p.id}>{p.name}</option>
        ))}
      </select>
    </label>
  );
}
