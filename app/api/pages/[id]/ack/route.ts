import { acknowledgePage } from "@/lib/actions";
import { route } from "@/lib/api";

export const POST = route<{ id: string }>("responder", async ({ params, user }) =>
  acknowledgePage(params.id, { via: "app", actor: user }),
);
