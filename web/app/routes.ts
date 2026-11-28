import { index, type RouteConfig, route } from "@react-router/dev/routes"

const proxyRoute = (path: string, file: string) => route(path, file)

export default [
  index("routes/home.tsx"),
  route("app", "routes/app-layout.tsx", [
    index("routes/app.index.tsx"),
    route("activity", "routes/app.activity.tsx"),
    route("expenses", "routes/app.expenses.tsx"),
    route("friends", "routes/app.friends.tsx"),
    route("friends/:personId", "routes/app.friend.tsx"),
    route("groups", "routes/app.groups.tsx"),
    route("groups/new", "routes/app.groups.new.tsx"),
    route("groups/:groupId", "routes/app.group.tsx", [
      index("routes/app.group.index.tsx"),
      route("balances", "routes/app.group.balances.tsx"),
      route("settings", "routes/app.group.settings.tsx"),
    ]),
    route("settings", "routes/app.settings.tsx"),
  ]),
  route("join/:token", "routes/join.$token.tsx"),
  route("auth/google/start", "routes/auth.google.start.ts"),
  route("auth/callback", "routes/auth.callback.ts"),
  route("auth/logout", "routes/auth.logout.ts"),
  route("auth/mobile/discovery", "routes/auth.mobile.discovery.ts"),
  route("auth/mobile/start", "routes/auth.mobile.start.ts"),
  route("auth/mobile/token", "routes/auth.mobile.token.ts"),
  route("claim", "routes/claim.tsx"),
  proxyRoute("auth.md", "routes/auth-md.proxy.ts"),
  proxyRoute(".well-known/*", "routes/well-known.proxy.ts"),
  proxyRoute("agent/*", "routes/agent.proxy.ts"),
  proxyRoute("oauth2/*", "routes/oauth2.proxy.ts"),
  proxyRoute("v1/*", "routes/api.proxy.ts"),
  proxyRoute("docs", "routes/docs.proxy.ts"),
  proxyRoute("openapi", "routes/openapi.proxy.ts"),
  proxyRoute("openapi.json", "routes/openapi-json.proxy.ts"),
  proxyRoute("openapi.yaml", "routes/openapi-yaml.proxy.ts"),
  proxyRoute("schemas/*", "routes/schemas.proxy.ts"),
  proxyRoute("mcp", "routes/mcp.proxy.ts"),
  proxyRoute("mcp/*", "routes/mcp-splat.proxy.ts"),
] satisfies RouteConfig
