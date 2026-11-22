import express from "express";
import { migrateDatabase } from "@chipin/db";
import { getDb } from "@chipin/core";
import { readEnv } from "./env";
import { mountDiscoveryRoutes } from "./auth-md/routes";
import { mountMcpRoute } from "./mcp/route";
import { sendError } from "./http/respond";

const env = readEnv();
const app = express();
app.disable("x-powered-by");
// Behind Caddy: trust the first proxy hop so rate limits and audit rows see the client IP.
app.set("trust proxy", 1);
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "mcp", time: new Date().toISOString() });
});

mountDiscoveryRoutes(app, env);
mountMcpRoute(app, env);

app.use((_req, res) => {
  res.status(404).json({ error: { code: "not_found", message: "Not found" } });
});

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  // Never log request bodies or headers here: they can carry bearer and claim tokens.
  const message = error instanceof Error ? error.message : "Unexpected error";
  console.error("[mcp] unhandled:", message);
  if (!res.headersSent) sendError(res, error);
});

async function runMigrations(): Promise<void> {
  if (!env.runMigrations) return;
  if (!env.migrationsDir) {
    console.warn("[mcp] migrations directory not found; skipping migrations");
    return;
  }
  try {
    await migrateDatabase(getDb(), env.migrationsDir);
    console.log("[mcp] migrations up to date");
  } catch (error) {
    // The web container may be migrating concurrently; the server can still serve once it lands.
    console.error("[mcp] migration failed:", error instanceof Error ? error.message : error);
  }
}

async function main(): Promise<void> {
  await runMigrations();
  app.listen(env.port, () => {
    console.log(`[mcp] listening on :${env.port} (public ${env.publicBaseUrl}, web ${env.webBaseUrl})`);
  });
}

void main();
