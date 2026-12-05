/**
 * Isolated-database harness for unit tests.
 *
 * Builds a fresh SQLite file per suite from the checked-in migrations
 * (prisma/migrations) and points lib/db at it via DATABASE_URL *before* the
 * lib modules load. Nothing depends on your dev database, and the files
 * live in the OS temp directory.
 */
import fs from "fs";
import os from "os";
import path from "path";
import Database from "better-sqlite3";

const MIGRATIONS = path.resolve(__dirname, "../../prisma/migrations");

export function testDbPath(suite: string): string {
  return path.join(os.tmpdir(), `incidently-test-${suite}-${process.pid}.db`);
}

export function initTestDb(suite: string): string {
  const dest = testDbPath(suite);
  cleanupTestDb(dest);
  const db = new Database(dest);
  const dirs = fs
    .readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  for (const dir of dirs) db.exec(fs.readFileSync(path.join(MIGRATIONS, dir, "migration.sql"), "utf8"));
  db.close();
  process.env.DATABASE_URL = `file:${dest.replace(/\\/g, "/")}`;
  return dest;
}

export function cleanupTestDb(dest: string): void {
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    try {
      fs.unlinkSync(dest + suffix);
    } catch {
      /* not there, or windows still holds the handle; temp files either way */
    }
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function wipeAll(prisma: any): Promise<void> {
  await prisma.webhookDelivery.deleteMany();
  await prisma.webhookSubscription.deleteMany();
  await prisma.checklistItem.deleteMany();
  await prisma.checklistTemplateItem.deleteMany();
  await prisma.checklistTemplate.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.page.deleteMany();
  await prisma.jiraLink.deleteMany();
  await prisma.actionItem.deleteMany();
  await prisma.postmortem.deleteMany();
  await prisma.statusUpdate.deleteMany();
  await prisma.incidentEvent.deleteMany();
  await prisma.incidentRole.deleteMany();
  await prisma.alert.deleteMany();
  await prisma.incident.deleteMany();
  await prisma.escalationTarget.deleteMany();
  await prisma.escalationLevel.deleteMany();
  await prisma.shift.deleteMany();
  await prisma.scheduleMember.deleteMany();
  await prisma.schedule.deleteMany();
  await prisma.runbook.deleteMany();
  await prisma.maintenanceWindow.deleteMany();
  await prisma.service.deleteMany();
  await prisma.escalationPolicy.deleteMany();
  await prisma.slo.deleteMany();
  await prisma.apiKey.deleteMany();
  await prisma.session.deleteMany();
  await prisma.passwordToken.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.user.deleteMany();
  await prisma.setting.deleteMany();
}
