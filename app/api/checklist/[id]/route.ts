import { toggleChecklistItem } from "@/lib/checklists";
import { route, readJson, badRequest } from "@/lib/api";

export const PATCH = route<{ id: string }>("responder", async ({ req, params, user }) => {
  const body = await readJson(req);
  if (typeof body.done !== "boolean") throw badRequest("done (boolean) required");
  return toggleChecklistItem(params.id, body.done, user);
});
