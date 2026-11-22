import type { McpEnv } from "../env";

export const SCOPES = ["chipin.read", "chipin.write", "chipin.profile"] as const;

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
    agent_auth: {
      skill: `${env.publicBaseUrl}/auth.md`,
      identity_endpoint: `${env.publicBaseUrl}/agent/identity`,
      claim_endpoint: `${env.publicBaseUrl}/agent/identity/claim`,
      events_endpoint: `${env.publicBaseUrl}/agent/event/notify`,
      identity_types_supported: ["anonymous", "service_auth", "identity_assertion"],
      identity_assertion: { assertion_types_supported: ["urn:ietf:params:oauth:token-type:id-jag"] },
      events_supported: ["https://schemas.workos.com/events/agent/auth/identity/assertion/revoked"],
    },
  };
}
