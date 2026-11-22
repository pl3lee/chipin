import type { McpEnv } from "../env";

export const SCOPES = ["chipin.read", "chipin.write", "chipin.profile"] as const;
export const PRE_CLAIM_SCOPES = ["chipin.read"] as const;
export const POST_CLAIM_SCOPES = ["chipin.read", "chipin.write", "chipin.profile"] as const;

export function protectedResourceMetadata(env: McpEnv) {
  return {
    resource: `${env.publicBaseUrl}/`,
    resource_name: "ChipIn",
    resource_logo_uri: `${env.publicBaseUrl}/icon.svg`,
    authorization_servers: [`${env.publicBaseUrl}/`],
    scopes_supported: [...SCOPES],
    bearer_methods_supported: ["header"],
  };
}

export function authorizationServerMetadata(env: McpEnv) {
  const prm = protectedResourceMetadata(env);
  return {
    ...prm,
    issuer: env.publicBaseUrl,
    token_endpoint: `${env.publicBaseUrl}/oauth2/token`,
    revocation_endpoint: `${env.publicBaseUrl}/oauth2/revoke`,
    grant_types_supported: [
      "urn:ietf:params:oauth:grant-type:jwt-bearer",
      "urn:workos:agent-auth:grant-type:claim",
    ],
    response_types_supported: ["token"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    service_documentation: `${env.publicBaseUrl}/auth.md`,
    agent_auth: {
      skill: `${env.publicBaseUrl}/auth.md`,
      identity_endpoint: `${env.publicBaseUrl}/agent/identity`,
      claim_endpoint: `${env.publicBaseUrl}/agent/identity/claim`,
      claim_view_endpoint: `${env.publicBaseUrl}/agent/identity/claim/view`,
      events_endpoint: `${env.publicBaseUrl}/agent/event/notify`,
      mcp_endpoint: `${env.publicBaseUrl}/mcp`,
      identity_types_supported: ["anonymous", "identity_assertion", "service_auth"],
      identity_assertion: { assertion_types_supported: ["urn:ietf:params:oauth:token-type:id-jag"] },
      scopes: { pre_claim: [...PRE_CLAIM_SCOPES], post_claim: [...POST_CLAIM_SCOPES] },
      claim: { interval: 5, user_code_seconds: 600, claim_window_seconds: 86_400, user_code_length: 6 },
      access_token_ttl_seconds: 3600,
      identity_assertion_ttl_seconds: 86_400,
      /** This server does not ingest upstream security events; revocation happens at /oauth2/revoke. */
      events_supported: [],
    },
  };
}
