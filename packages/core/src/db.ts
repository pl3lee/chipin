import { createDb, type Database } from "@chipin/db";

let cached: Database | undefined;

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  return url;
}

export function getDb(): Database {
  if (!cached) cached = createDb(databaseUrl(), { max: Number(process.env.DB_POOL_MAX ?? 10) });
  return cached;
}

export function setDb(db: Database): void {
  cached = db;
}

export function publicBaseUrl(): string {
  return (process.env.PUBLIC_BASE_URL ?? "http://localhost:8080").replace(/\/$/, "");
}
