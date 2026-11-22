import express from "express";
import { readEnv } from "./env";
import { mountDiscoveryRoutes } from "./auth-md/routes";
import { mountMcpRoute } from "./mcp/route";

const env = readEnv();
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

app.get("/health", async (_req, res) => {
  res.json({ ok: true, service: "mcp", time: new Date().toISOString() });
});

mountDiscoveryRoutes(app, env);
mountMcpRoute(app, env);

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[mcp] unhandled", error);
  if (!res.headersSent) {
    res.status(500).json({ error: { code: "server_error", message: "Unexpected error" } });
  }
});

app.listen(env.port, () => {
  console.log(`[mcp] listening on :${env.port} (public ${env.publicBaseUrl})`);
});
