import { describe, expect, it } from "vitest";
import { authorizationServerMetadata, protectedResourceMetadata } from "../src/auth-md/metadata";
import { readEnv } from "../src/env";
import { TOOLS, WRITE_TOOLS } from "../src/mcp/tools";

process.env.DATABASE_URL ??= "postgres://chipin:chipin@localhost:55432/chipin";
process.env.PUBLIC_BASE_URL = "http://agents.example.test";
process.env.SESSION_SECRET = "test-session-secret-please-change-32-chars";

const env = readEnv();

describe("auth.md metadata", () => {
  it("advertises the protected resource and its scopes", () => {
    const prm = protectedResourceMetadata(env);
    expect(prm.resource).toBe("http://agents.example.test/");
    expect(prm.authorization_servers).toEqual(["http://agents.example.test/"]);
    expect(prm.scopes_supported).toEqual(["chipin.read", "chipin.write", "chipin.profile"]);
    expect(prm.bearer_methods_supported).toEqual(["header"]);
  });

  it("advertises both grants, the claim window and the token TTL", () => {
    const as = authorizationServerMetadata(env);
    expect(as.token_endpoint).toBe("http://agents.example.test/oauth2/token");
    expect(as.revocation_endpoint).toBe("http://agents.example.test/oauth2/revoke");
    expect(as.grant_types_supported).toEqual([
      "urn:ietf:params:oauth:grant-type:jwt-bearer",
      "urn:workos:agent-auth:grant-type:claim",
    ]);
    expect(as.agent_auth.identity_types_supported).toEqual(["anonymous", "identity_assertion", "service_auth"]);
    expect(as.agent_auth.claim).toMatchObject({ interval: 5, user_code_seconds: 600, user_code_length: 6 });
    expect(as.agent_auth.access_token_ttl_seconds).toBe(3600);
    expect(as.agent_auth.scopes.pre_claim).toEqual(["chipin.read"]);
    expect(as.agent_auth.scopes.post_claim).toContain("chipin.write");
    expect(as.agent_auth.mcp_endpoint).toBe("http://agents.example.test/mcp");
  });
});

describe("MCP tool catalogue", () => {
  it("exposes the full tool surface with unique names", () => {
    const names = TOOLS.map((tool) => tool.name);
    expect(names).toHaveLength(21);
    expect(new Set(names).size).toBe(names.length);
    for (const required of [
      "whoami",
      "list_groups",
      "get_group",
      "create_group",
      "add_group_member",
      "list_expenses",
      "get_expense",
      "create_expense",
      "update_expense",
      "delete_expense",
      "add_comment",
      "get_balances",
      "simplify_debts",
      "list_settlements",
      "create_settlement",
      "get_insights",
      "search_expenses",
      "list_recurring",
      "create_recurring",
      "get_budget_status",
      "list_activity",
    ]) {
      expect(names).toContain(required);
    }
  });

  it("gates every mutation behind chipin.write and every read behind chipin.read", () => {
    for (const tool of TOOLS) {
      expect(tool.description.length).toBeGreaterThan(20);
      expect(["chipin.read", "chipin.write"]).toContain(tool.scope);
      expect(WRITE_TOOLS.has(tool.name)).toBe(tool.scope === "chipin.write");
    }
    expect(WRITE_TOOLS.size).toBe(8);
    expect(TOOLS.find((tool) => tool.name === "whoami")?.scope).toBe("chipin.read");
  });
});
