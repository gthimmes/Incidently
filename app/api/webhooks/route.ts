import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { newWebhookSecret, webhookUrlProblem, WEBHOOK_EVENTS } from "@/lib/webhooks";
import { route, readJson, badRequest, str } from "@/lib/api";
import { audit } from "@/lib/audit";

export const GET = route("admin", async () => {
  const subs = await prisma.webhookSubscription.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      deliveries: { orderBy: { createdAt: "desc" }, take: 10 },
      _count: { select: { deliveries: true } },
    },
  });
  // never return secrets on reads
  return subs.map((s) => {
    const safe: Partial<typeof s> = { ...s };
    delete safe.secret;
    return safe;
  });
});

export const POST = route("admin", async ({ req, user }) => {
  const body = await readJson(req);
  const name = str(body, "name", { max: 100 });
  const url = str(body, "url", { max: 2000 });
  if (!name || !url) throw badRequest("name and url required");
  const problem = await webhookUrlProblem(url);
  if (problem) throw badRequest(problem);
  const events: string[] = Array.isArray(body.events) && body.events.length > 0 ? (body.events as string[]) : ["*"];
  const invalid = events.filter((e) => e !== "*" && !(WEBHOOK_EVENTS as readonly string[]).includes(e));
  if (invalid.length > 0) throw badRequest(`unknown events: ${invalid.join(", ")}`);

  const secret = newWebhookSecret();
  const sub = await prisma.webhookSubscription.create({
    data: { name, url, secret, events: JSON.stringify(events) },
  });
  await audit(user, "webhook.created", name, url);
  // the secret is returned exactly once, at creation
  return NextResponse.json({ id: sub.id, name: sub.name, url: sub.url, events, secret }, { status: 201 });
});
