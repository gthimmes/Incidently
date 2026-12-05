// Wrapper for every internal API route: authentication, role check,
// cross-site request protection, and consistent error responses.
//
//   export const POST = route("responder", async ({ req, params, user }) => { ... });
//
// The handler may return a Response or a plain value (sent as JSON).

import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "./auth";
import { roleAtLeast, type Role, type SessionUser } from "./auth-core";
import { appUrl } from "./config";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string) => new ApiError(400, message);
export const notFound = (message = "not found") => new ApiError(404, message);

type RouteContext<P> = { params: Promise<P> };

interface HandlerArgs<P, U> {
  req: NextRequest;
  params: P;
  user: U;
}

/** Mutating requests must come from our own origin (defence against CSRF on top of SameSite cookies). */
function crossSite(req: NextRequest): boolean {
  if (req.method === "GET" || req.method === "HEAD") return false;
  const origin = req.headers.get("origin");
  if (!origin) return false; // non-browser client
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    const from = new URL(origin);
    if (from.host === host) return false;
    // behind a proxy that rewrites Host, the configured public URL is the truth
    const base = appUrl();
    return !(base && new URL(base).origin === from.origin);
  } catch {
    return true;
  }
}

function errorResponse(e: unknown): NextResponse {
  if (e instanceof ApiError) {
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
  const code = (e as { code?: string } | null)?.code;
  if (code === "P2025") return NextResponse.json({ error: "not found" }, { status: 404 });
  if (code === "P2002") return NextResponse.json({ error: "already exists" }, { status: 409 });
  if (code === "P2003") {
    return NextResponse.json({ error: "refers to something that does not exist, or is still in use" }, { status: 409 });
  }
  console.error("[incidently] unhandled API error:", e);
  return NextResponse.json({ error: "internal error" }, { status: 500 });
}

function finish(result: unknown): Response {
  return result instanceof Response ? result : NextResponse.json(result ?? { ok: true });
}

/** A route that requires a signed-in user with at least the given role. */
export function route<P = Record<string, never>>(
  min: Role,
  handler: (args: HandlerArgs<P, SessionUser>) => Promise<unknown>,
) {
  return async (req: NextRequest, ctx: RouteContext<P>): Promise<Response> => {
    try {
      if (crossSite(req)) throw new ApiError(403, "cross-site request refused");
      const user = await getCurrentUser();
      if (!user) throw new ApiError(401, "sign in required");
      if (!roleAtLeast(user.role, min)) throw new ApiError(403, `requires the ${min} role`);
      return finish(await handler({ req, params: await ctx.params, user }));
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** A route with its own authentication (login, API keys, provider webhooks). */
export function publicRoute<P = Record<string, never>>(
  handler: (args: HandlerArgs<P, null>) => Promise<unknown>,
) {
  return async (req: NextRequest, ctx: RouteContext<P>): Promise<Response> => {
    try {
      return finish(await handler({ req, params: await ctx.params, user: null }));
    } catch (e) {
      return errorResponse(e);
    }
  };
}

// ─── Body parsing & validation ──────────────────────────────────────────────

export type Json = Record<string, unknown>;

export async function readJson(req: Request): Promise<Json> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw badRequest("invalid JSON body");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw badRequest("JSON object expected");
  return body as Json;
}

/** Trimmed string field. Throws 400 if required and missing, or too long. */
export function str(body: Json, key: string, opts: { required?: boolean; max?: number } = {}): string | undefined {
  const raw = body[key];
  if (raw == null || raw === "") {
    if (opts.required) throw badRequest(`${key} is required`);
    return undefined;
  }
  if (typeof raw !== "string") throw badRequest(`${key} must be a string`);
  const value = raw.trim();
  if (!value) {
    if (opts.required) throw badRequest(`${key} is required`);
    return undefined;
  }
  const max = opts.max ?? 2000;
  if (value.length > max) throw badRequest(`${key} must be at most ${max} characters`);
  return value;
}

export function requiredStr(body: Json, key: string, max?: number): string {
  return str(body, key, { required: true, max }) as string;
}

export function oneOf<T extends string>(body: Json, key: string, allowed: readonly T[], required: true): T;
export function oneOf<T extends string>(body: Json, key: string, allowed: readonly T[], required?: false): T | undefined;
export function oneOf<T extends string>(body: Json, key: string, allowed: readonly T[], required = false): T | undefined {
  const raw = body[key];
  if (raw == null || raw === "") {
    if (required) throw badRequest(`${key} is required`);
    return undefined;
  }
  if (typeof raw !== "string" || !allowed.includes(raw as T)) {
    throw badRequest(`${key} must be one of: ${allowed.join(", ")}`);
  }
  return raw as T;
}

export function int(body: Json, key: string, opts: { min: number; max: number; required?: boolean }): number | undefined {
  const raw = body[key];
  if (raw == null || raw === "") {
    if (opts.required) throw badRequest(`${key} is required`);
    return undefined;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < opts.min || n > opts.max) {
    throw badRequest(`${key} must be a whole number between ${opts.min} and ${opts.max}`);
  }
  return n;
}

export function date(body: Json, key: string, required = false): Date | undefined {
  const raw = body[key];
  if (raw == null || raw === "") {
    if (required) throw badRequest(`${key} is required`);
    return undefined;
  }
  const d = new Date(raw as string);
  if (Number.isNaN(d.getTime())) throw badRequest(`${key} must be a valid date`);
  return d;
}
