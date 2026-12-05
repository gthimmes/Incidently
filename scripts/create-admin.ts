/* Create an admin, or rescue access when nobody can sign in.

     npx tsx scripts/create-admin.ts <email> "<name>" [password]

   Creates the user if needed, makes them an active admin, and either sets
   the given password or prints a one-time set-password link. */
import { prisma } from "../lib/db";
import { createPasswordToken, hashPassword, normalizeEmail, passwordProblem } from "../lib/auth-core";
import { avatarColorFor, validEmail } from "../lib/users";
import { appUrl } from "../lib/config";
import { audit } from "../lib/audit";

async function main() {
  const [rawEmail, name, password] = process.argv.slice(2);
  if (!rawEmail || !name) {
    console.error('Usage: npx tsx scripts/create-admin.ts <email> "<name>" [password]');
    process.exit(2);
  }
  const email = normalizeEmail(rawEmail);
  if (!validEmail(email)) throw new Error(`"${rawEmail}" is not a valid email address`);
  if (password !== undefined) {
    const problem = passwordProblem(password);
    if (problem) throw new Error(problem);
  }

  const passwordHash = password ? await hashPassword(password) : undefined;
  const user = await prisma.user.upsert({
    where: { email },
    create: { email, name, role: "admin", avatarColor: avatarColorFor(email), passwordHash },
    update: { name, role: "admin", active: true, ...(passwordHash ? { passwordHash } : {}) },
  });
  await audit(null, "user.admin_granted", user.email, "via scripts/create-admin.ts");

  console.log(`${user.name} <${user.email}> is an active admin.`);
  if (password) {
    console.log("Password set. Sign in at /login.");
  } else {
    const token = await createPasswordToken(user.id, "invite");
    console.log("Set a password with this one-time link (valid 7 days):");
    console.log(`  ${appUrl() ?? "<APP_URL>"}/set-password/${token}`);
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
