import { prisma } from "@/lib/db";
import { acknowledgeAllPagesForUser } from "@/lib/actions";
import { publicRoute } from "@/lib/api";
import { readTwilioRequest, twiml } from "@/lib/twilio-inbound";

// Inbound SMS webhook: point your Twilio number's "A message comes in"
// setting at  <APP_URL>/api/twilio/sms  (HTTP POST).
// Replying ACK (or A / YES / 1) acknowledges every open page for the sender.
export const POST = publicRoute(async ({ req }) => {
  const params = await readTwilioRequest(req);
  const from = (params.From ?? "").replace(/[^\d+]/g, "");
  const text = (params.Body ?? "").trim().toLowerCase();

  const user = from ? await prisma.user.findFirst({ where: { phone: from, active: true } }) : null;
  if (!user) return twiml("<Message>This number is not registered with Incidently.</Message>");

  if (!/^(ack|a|yes|y|1|ok)\b/.test(text)) {
    return twiml("<Message>Reply ACK to acknowledge your open pages.</Message>");
  }
  const incidents = await acknowledgeAllPagesForUser(user.id, "sms");
  if (incidents.length === 0) return twiml("<Message>You have no open pages.</Message>");
  return twiml(`<Message>Acknowledged ${incidents.map((i) => `INC-${i.number}`).join(", ")}.</Message>`);
});
