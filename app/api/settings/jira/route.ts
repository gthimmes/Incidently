import { getJiraConfig, saveJiraConfig, testJiraConnection } from "@/lib/jira";
import { route, readJson, badRequest } from "@/lib/api";
import { audit } from "@/lib/audit";

export const GET = route("admin", async () => {
  const cfg = await getJiraConfig();
  // never leak the token back to the client
  return { ...cfg, apiToken: cfg.apiToken ? "•••" : "" };
});

export const POST = route("admin", async ({ req, user }) => {
  const body = await readJson(req);
  const patch: Record<string, unknown> = {};
  for (const k of ["baseUrl", "email", "projectKey"] as const) {
    if (k in body) {
      if (typeof body[k] !== "string") throw badRequest(`${k} must be a string`);
      patch[k] = (body[k] as string).trim();
    }
  }
  if (typeof patch.baseUrl === "string" && patch.baseUrl) {
    if (!/^https?:\/\//i.test(patch.baseUrl)) throw badRequest("baseUrl must start with https://");
    patch.baseUrl = patch.baseUrl.replace(/\/+$/, "");
  }
  if ("mockMode" in body) patch.mockMode = Boolean(body.mockMode);
  if (typeof body.apiToken === "string" && body.apiToken && body.apiToken !== "•••") patch.apiToken = body.apiToken;
  await saveJiraConfig(patch);
  await audit(user, "jira.updated");
  if (body.test) return testJiraConnection();
  return { ok: true, message: "Saved" };
});
