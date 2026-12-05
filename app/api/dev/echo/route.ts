import { publicRoute, notFound } from "@/lib/api";
import { demoToolsEnabled } from "@/lib/config";

// Local webhook receiver for demos and tests: accepts any signed delivery
// and echoes what it saw. Point a subscription at /api/dev/echo to watch
// the outbound pipeline succeed without any external service.
// Disabled in production unless ENABLE_DEMO_TOOLS=1.
export const POST = publicRoute(async ({ req }) => {
  if (!demoToolsEnabled()) throw notFound();
  const body = await req.text();
  return {
    ok: true,
    event: req.headers.get("x-incidently-event"),
    delivery: req.headers.get("x-incidently-delivery"),
    signature_present: Boolean(req.headers.get("x-incidently-signature")),
    bytes: body.length,
  };
});
