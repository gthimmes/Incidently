import { NextResponse } from "next/server";
import { ingestAlert, ingestTokenValid, type IngestPayload } from "@/lib/alerts";
import { publicRoute, readJson, badRequest, ApiError } from "@/lib/api";

// Webhook for monitoring tools. Authenticate with the ingest token via
// `Authorization: Bearer <token>`, `X-Incidently-Token: <token>`, or a
// `?token=` query param (for tools that can't set headers).
export const POST = publicRoute(async ({ req }) => {
  const supplied =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    req.headers.get("x-incidently-token") ??
    req.nextUrl.searchParams.get("token");
  if (!(await ingestTokenValid(supplied))) throw new ApiError(401, "invalid ingest token");

  const body = await readJson(req);
  if (typeof body.title !== "string" || !body.title.trim()) throw badRequest("title is required");

  const result = await ingestAlert(body as IngestPayload);
  return NextResponse.json(result, { status: 202 });
});
