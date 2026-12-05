import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { request } from "@playwright/test";

export const AUTH_STATE = path.resolve(__dirname, ".auth", "admin.json");
const BASE = process.env.APP_URL || "http://localhost:3000";

// Reseed so every E2E run starts from the same demo state (INC-1006 live on
// Payments, 6 services, 3 runbooks, 4 alerts), then sign in as the seeded
// admin once and save the session for every spec.
export default async function globalSetup() {
  execSync("npx tsx prisma/seed.ts", {
    cwd: path.resolve(__dirname, ".."),
    stdio: "pipe",
  });

  fs.mkdirSync(path.dirname(AUTH_STATE), { recursive: true });
  const api = await request.newContext({ baseURL: BASE });
  const res = await api.post("/api/auth/login", {
    data: { email: "glenn.thimmes@aiwyn.ai", password: process.env.SEED_PASSWORD || "incidently-demo" },
  });
  if (!res.ok()) throw new Error(`E2E sign-in failed: ${res.status()} ${await res.text()}`);
  await api.storageState({ path: AUTH_STATE });
  await api.dispose();
}
