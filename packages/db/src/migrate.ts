import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { Database } from "./client";

const LOCK_ID = 728_113_402;

export async function migrateDatabase(db: Database, migrationsFolder?: string): Promise<void> {
  const folder =
    migrationsFolder ??
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
  await db.$client.unsafe(`select pg_advisory_lock(${LOCK_ID})`);
  try {
    await migrate(db, { migrationsFolder: folder });
  } finally {
    await db.$client.unsafe(`select pg_advisory_unlock(${LOCK_ID})`);
  }
}
