import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../../"),
  serverExternalPackages: ["postgres"],
  transpilePackages: ["@chipin/core", "@chipin/db", "@chipin/domain", "@chipin/contracts"],
  experimental: {
    serverActions: { bodySizeLimit: "12mb" },
  },
  typedRoutes: false,
};

export default nextConfig;
