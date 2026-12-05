import { consumePasswordToken, createSession, passwordProblem } from "@/lib/auth-core";
import { setSessionCookie } from "@/lib/auth";
import { publicRoute, readJson, requiredStr, ApiError, badRequest } from "@/lib/api";
import { audit } from "@/lib/audit";

// Set a password from a one-time invite/reset link, then sign in.
export const POST = publicRoute(async ({ req }) => {
  const body = await readJson(req);
  const token = requiredStr(body, "token", 200);
  const problem = passwordProblem(body.password);
  if (problem) throw badRequest(problem);

  const user = await consumePasswordToken(token, body.password as string);
  if (!user) throw new ApiError(410, "This link has expired or was already used. Ask an admin for a new one.");
  await audit(user, "user.password_set", user.email);

  const session = await createSession(user.id, req.headers.get("user-agent"));
  await setSessionCookie(session.token);
  return { ok: true };
});
