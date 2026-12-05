import { PrismaClient } from "@prisma/client";
import { createSqliteAdapter } from "./sqlite-adapter";

// DATABASE_URL override lets tests point at an isolated database;
// production/dev fall back to prisma/dev.db (see sqlite-adapter.ts).
function createClient() {
  return new PrismaClient({
    adapter: createSqliteAdapter(),
    log: ["warn", "error"],
    // Secrets are left out of every query result unless a query asks for them
    // by name (`omit: { passwordHash: false }`). Pages hand whole rows to
    // browser components, so this is what keeps hashes and tokens server-side.
    omit: {
      user: { passwordHash: true },
      page: { ackToken: true },
      session: { tokenHash: true },
      passwordToken: { tokenHash: true },
      apiKey: { keyHash: true },
    },
  });
}

const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof createClient> };

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
