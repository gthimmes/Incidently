import {
  authenticate,
  clearLoginFailures,
  createSession,
  loginBlocked,
  normalizeEmail,
  recordLoginFailure,
} from "@/lib/auth-core";
import { setSessionCookie } from "@/lib/auth";
import { publicRoute, readJson, ApiError } from "@/lib/api";

export const POST = publicRoute(async ({ req }) => {
  const body = await readJson(req);
  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) throw new ApiError(400, "email and password are required");

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const keys = [`email:${email}`, `ip:${ip}:${email}`];
  if (keys.some((k) => loginBlocked(k))) {
    throw new ApiError(429, "Too many failed attempts. Try again in 15 minutes.");
  }

  const user = await authenticate(email, password);
  if (!user) {
    keys.forEach((k) => recordLoginFailure(k));
    throw new ApiError(401, "Incorrect email or password");
  }
  keys.forEach(clearLoginFailures);

  const { token } = await createSession(user.id, req.headers.get("user-agent"));
  await setSessionCookie(token);
  return { ok: true, user: { name: user.name, role: user.role } };
});
