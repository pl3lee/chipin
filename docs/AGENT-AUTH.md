# Agent auth (auth.md profile)

We implement the workos `auth.md` profile, not vanilla RFC 8628, so the grant is namespaced and
cannot collide with a device flow at the same token endpoint.

## Discovery

| Endpoint | Purpose |
| --- | --- |
| `GET /auth.md` | Markdown instructions for agents (public) |
| `GET /.well-known/oauth-protected-resource` | PRM: resource, authorization_servers, scopes |
| `GET /.well-known/oauth-authorization-server` | AS metadata incl. `agent_auth` block |
| `POST /agent/identity` | Register: `anonymous` | `service_auth` | `identity_assertion` |
| `POST /agent/identity/claim` | Start/refresh a claim ceremony |
| `GET /agent/identity/claim/view` | Browser page data for the claim UI |
| `POST /oauth2/token` | grants: `urn:ietf:params:oauth:grant-type:jwt-bearer`, `urn:workos:agent-auth:grant-type:claim` |
| `POST /oauth2/revoke` | RFC 7009 revocation |
| `GET/POST /mcp` | MCP Streamable HTTP (401 + WWW-Authenticate when unauthenticated) |

## Claim flow

1. Agent POSTs `/agent/identity` (`anonymous` or `service_auth` + `login_hint`).
2. Response carries `claim_token`, `claim.user_code`, `claim.verification_uri`, `interval`.
3. Agent shows the user the URI + code.
4. User signs in on the web app and confirms the code at `/agent/claim?claim_attempt_token=...`.
5. Agent polls `/oauth2/token` with `grant_type=urn:workos:agent-auth:grant-type:claim`.
   `authorization_pending` → `slow_down` → token response with `access_token` + `identity_assertion`.
6. Agent calls `/mcp` with `Authorization: Bearer <access_token>`.

Tokens: opaque 32-byte random, stored only as SHA-256 hash. Access tokens live 1h; the
`identity_assertion` (service-signed JWT, 24h) exchanges for a fresh access token via the
jwt-bearer grant. Revoking a registration revokes every token it minted and drops the delegation.

## Scopes

| Scope | Grants |
| --- | --- |
| `chipin.read` | List/read groups, expenses, balances, activity, insights |
| `chipin.write` | Create/update/delete expenses, settlements, groups, comments |
| `chipin.profile` | Read the acting user's profile |

Anonymous registrations start with `chipin.read`; claiming upgrades to `chipin.read chipin.write
chipin.profile`.
