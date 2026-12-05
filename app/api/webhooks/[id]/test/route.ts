import { NextResponse } from "next/server";
import { sendTestDelivery } from "@/lib/webhooks";
import { route } from "@/lib/api";

export const POST = route<{ id: string }>("admin", async ({ params }) =>
  NextResponse.json(await sendTestDelivery(params.id), { status: 201 }),
);
