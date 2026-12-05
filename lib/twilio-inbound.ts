// Shared handling for webhooks Twilio calls on us (SMS replies, call keypresses).

import { NextRequest } from "next/server";
import { appUrl } from "./config";
import { validTwilioSignature } from "./notify";
import { ApiError } from "./api";

export function twiml(inner: string): Response {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`, {
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}

/**
 * Parses the form body and verifies the request really came from Twilio.
 * Requires TWILIO_AUTH_TOKEN and APP_URL (the signature covers the public URL).
 */
export async function readTwilioRequest(req: NextRequest): Promise<Record<string, string>> {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const base = appUrl();
  if (!authToken || !base) throw new ApiError(503, "Twilio webhooks need TWILIO_AUTH_TOKEN and APP_URL");

  const form = await req.formData();
  const params: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") params[k] = v;

  const url = `${base}${req.nextUrl.pathname}${req.nextUrl.search}`;
  if (!validTwilioSignature(authToken, req.headers.get("x-twilio-signature"), url, params)) {
    throw new ApiError(403, "invalid Twilio signature");
  }
  return params;
}
