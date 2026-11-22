import path from "node:path";
import { existsSync } from "node:fs";

export interface McpEnv {
  port: number;
  publicBaseUrl: string;
  databaseUrl: string;
  sessionSecret: string;
  /** Base URL of the ChipIn web REST API. Tool handlers call it with the agent's bearer token. */
  webBaseUrl: string;
  /** Run pending migrations at boot (the container does this; disable with RUN_MIGRATIONS=false). */
  runMigrations: boolean;
  migrationsDir: string | null;
}

function resolveMigrationsDir(): string | null {
  const candidates = [
    process.env.MIGRATIONS_DIR,
    path.resolve(process.cwd(), "packages/db/drizzle"),
    path.resolve(process.cwd(), "../../packages/db/drizzle"),
    path.resolve(process.cwd(), "../db/drizzle"),
  ].filter((candidate): candidate is string => Boolean(candidate));
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, "meta", "_journal.json"))) return candidate;
  }
  return null;
}

export function readEnv(): McpEnv {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  const publicBaseUrl = (process.env.PUBLIC_BASE_URL ?? "http://localhost:8080").replace(/\/$/, "");
  const sessionSecret = process.env.SESSION_SECRET ?? "dev-only-change-me-please-32-chars-min";
  // @chipin/core reads these directly; pin them so the HTTP layer and the core agree.
  process.env.PUBLIC_BASE_URL = publicBaseUrl;
  process.env.SESSION_SECRET = sessionSecret;
  return {
    port: Number(process.env.PORT ?? 8788),
    publicBaseUrl,
    databaseUrl,
    sessionSecret,
    webBaseUrl: (process.env.WEB_BASE_URL ?? "http://web:3000").replace(/\/$/, ""),
    runMigrations: process.env.RUN_MIGRATIONS !== "false",
    migrationsDir: resolveMigrationsDir(),
  };
}
