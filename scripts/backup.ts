/* Consistent online backup of the SQLite database (safe while the app runs).

     npx tsx scripts/backup.ts [destination-directory]

   Writes incidently-YYYYMMDD-HHMMSS.db into the directory (default:
   ./backups, or BACKUP_DIR) and keeps the newest BACKUP_KEEP files
   (default 14). Schedule it with cron and copy the directory off the host.

   Restore: stop the app, replace the database file with a backup, start it. */
import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { sqliteDbPath } from "../lib/sqlite-adapter";

async function main() {
  const source = sqliteDbPath();
  if (!fs.existsSync(source)) throw new Error(`database not found at ${source}`);
  const dir = path.resolve(process.argv[2] ?? process.env.BACKUP_DIR ?? "backups");
  const keep = Math.max(1, Number(process.env.BACKUP_KEEP ?? 14));
  fs.mkdirSync(dir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const dest = path.join(dir, `incidently-${stamp}.db`);

  const db = new Database(source, { readonly: true });
  try {
    await db.backup(dest);
  } finally {
    db.close();
  }

  // verify the copy opens and passes SQLite's own integrity check
  const copy = new Database(dest, { readonly: true });
  const [{ integrity_check: result }] = copy.pragma("integrity_check") as { integrity_check: string }[];
  copy.close();
  if (result !== "ok") throw new Error(`backup failed its integrity check: ${result}`);

  const old = fs
    .readdirSync(dir)
    .filter((f) => /^incidently-\d{8}-\d{6}\.db$/.test(f))
    .sort()
    .reverse()
    .slice(keep);
  for (const f of old) fs.unlinkSync(path.join(dir, f));

  const kb = Math.round(fs.statSync(dest).size / 1024);
  console.log(`Backed up ${source} -> ${dest} (${kb} KB, integrity ok). Removed ${old.length} old backup(s).`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
