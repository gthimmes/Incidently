import { prisma } from "@/lib/db";
import { acknowledgePage } from "@/lib/actions";
import { publicRoute } from "@/lib/api";
import { appUrl } from "@/lib/config";
import { voiceTwiml } from "@/lib/notify";
import { readTwilioRequest, twiml } from "@/lib/twilio-inbound";

// Call script for a voice page. Twilio fetches this when the responder
// answers, and posts back here with Digits when they press a key.
export const POST = publicRoute<{ token: string }>(async ({ req, params }) => {
  const form = await readTwilioRequest(req);
  const page = await prisma.page.findUnique({
    where: { ackToken: params.token },
    include: { incident: true },
  });
  if (!page) return twiml('<Say voice="alice">This page is no longer valid. Goodbye.</Say>');

  if (form.Digits) {
    if (form.Digits === "1") {
      await acknowledgePage(page.id, { via: "voice" });
      return twiml('<Say voice="alice">Acknowledged. Thank you.</Say>');
    }
    return twiml('<Say voice="alice">Not acknowledged. Goodbye.</Say>');
  }

  const inc = page.incident;
  const message = `This is Incidently. You are being paged for ${inc.severity.replace("sev", "sev ")} incident ${inc.number}: ${inc.title}.`;
  const xml = voiceTwiml(message, `${appUrl()}/api/twilio/voice/${params.token}`);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>${xml}`, {
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
});
