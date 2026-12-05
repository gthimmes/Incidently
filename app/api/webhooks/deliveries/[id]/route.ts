import { NextResponse } from "next/server";
import { redeliver } from "@/lib/webhooks";
import { route } from "@/lib/api";

// POST = redeliver this delivery's exact payload as a new attempt
export const POST = route<{ id: string }>("admin", async ({ params }) =>
  NextResponse.json(await redeliver(params.id), { status: 201 }),
);
