export interface McpEnv {
  port: number;
  publicBaseUrl: string;
  databaseUrl: string;
  sessionSecret: string;
}

export function readEnv(): McpEnv {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  return {
    port: Number(process.env.PORT ?? 8788),
    publicBaseUrl: (process.env.PUBLIC_BASE_URL ?? "http://localhost:8080").replace(/\/$/, ""),
    databaseUrl,
    sessionSecret: process.env.SESSION_SECRET ?? "dev-only-change-me-please-32-chars-min",
  };
}
