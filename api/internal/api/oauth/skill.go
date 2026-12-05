package oauth

import (
	"net/http"
	"strings"

	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
)

func (h AgentHandler) skill(w http.ResponseWriter, r *http.Request) {
	document := skillDocument(h.origin(r), h.scopes)

	w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
	w.Header().Set("Cache-Control", "public, max-age=300")
	w.WriteHeader(http.StatusOK)

	if _, err := w.Write([]byte(document)); err != nil {
		sharedapi.LogInternalError(r.Context(), err)
	}
}

const skillDocumentTemplate = `# auth.md — {{resource_name}}

You are an agent. This server is its own OAuth 2.1 authorization server, so a person
approves you in a ChipIn client and you receive an access token. There are no API
keys: never ask a person for one.

ChipIn records who paid for shared costs and who owes whom, for friends,
households and trips: groups, expenses and payments, net balances, settle-up
suggestions, activity, and a Splitwise-style CSV import and export. One access
token works for both surfaces:

- REST JSON under {{base_url}}/v1 (amounts are integer minor units plus an ISO
  4217 currency code, for example {"currency": "USD", "amount_minor": 1234})
- MCP over Streamable HTTP at {{base_url}}/mcp (amounts are decimal strings such
  as "12.34")

## Discovery

- Protected resource metadata: GET {{base_url}}/.well-known/oauth-protected-resource
  (for MCP: GET {{base_url}}/.well-known/oauth-protected-resource/mcp)
- Authorization server metadata: GET {{base_url}}/.well-known/oauth-authorization-server

Both are served on the public origin, the same origin as the web app. A request
without a valid token gets 401 with a WWW-Authenticate header naming the protected
resource metadata, so you can find this document from any refusal.

Every client is public: no secret, token_endpoint_auth_method "none", and PKCE
S256 is required for the code flow. Scopes are {{scopes}}: GET and HEAD REST calls
and the MCP read tools need api.read, every other call needs api.write.

## Register

Two ways, both without a human:

1. Client ID metadata document: use the https URL of a JSON document you host as
   your client_id. The document needs client_id (that same URL), client_name,
   redirect_uris, and no secret-based token_endpoint_auth_method. It is cached for
   its Cache-Control max-age, between five minutes and 24 hours. This is the
   registration-free option and the one most MCP clients use.
2. Dynamic registration: POST {{base_url}}/oauth2/register with a JSON body:

       {"client_name": "My agent", "redirect_uris": ["https://my.example/callback"],
        "grant_types": ["authorization_code", "refresh_token"]}

   The answer is 201 with client_id (cic_...), client_id_issued_at and the stored
   metadata. client_name is required and at most 100 characters, at most 10
   redirect URIs, and authorization_code needs at least one. A browserless client
   asks for "urn:ietf:params:oauth:grant-type:device_code" as well.

Redirect URIs: https URIs match exactly; http on localhost, 127.0.0.1 and [::1]
matches with any port; a private-use scheme such as cursor:// matches exactly.
javascript, data, file, vbscript, blob and about are refused.

## Authorization code flow

1. Open a browser at:

       {{base_url}}/oauth2/authorize?response_type=code&client_id=<id>
         &redirect_uri=<uri>&code_challenge=<S256>&code_challenge_method=S256
         &state=<state>&scope={{scopes}}

   The person signs in, sees what you are asking for and allows or denies it.
2. Your redirect URI receives code and state, or error=access_denied.
3. Exchange the code, form-encoded:

       POST {{base_url}}/oauth2/token
       grant_type=authorization_code&code=<code>&redirect_uri=<uri>
         &client_id=<id>&code_verifier=<verifier>

   The answer is access_token, token_type "Bearer", expires_in, refresh_token and
   scope.

## Device flow (no browser)

1. POST {{base_url}}/oauth2/device_authorization with form
   client_id, scope?, resource? and the answer carries device_code, user_code,
   verification_uri, verification_uri_complete, expires_in 600 and interval 5.
2. Tell the person to open verification_uri ({{base_url}}/device) and enter
   user_code, or to open verification_uri_complete. They approve it in the web app
   or in the mobile app under Settings, Agents, Approve a device.
3. Poll POST {{base_url}}/oauth2/token with form
   grant_type=urn:ietf:params:oauth:grant-type:device_code&device_code&client_id:

   - error "authorization_pending": keep polling after interval.
   - error "slow_down": add at least 5 seconds to your interval.
   - error "access_denied": the person refused; stop.
   - error "expired_token": start again at step 1.
   - 200 with the token pair: you are connected.

## Use the token

    Authorization: Bearer <access_token>

The access token lasts {{access_ttl}}. Send it on every REST call and as the
Authorization header of the MCP Streamable HTTP request. A token without the scope
a call needs gets 403 with a WWW-Authenticate header carrying
error="insufficient_scope" and the scope you need.

## Refresh

Refresh tokens last {{refresh_ttl}} from their issue and slide forward with every
rotation:

    POST {{base_url}}/oauth2/token
    grant_type=refresh_token&refresh_token=<refresh_token>&client_id=<id>
      &scope=<optional, narrower>

The old refresh token stops working at once; store the new pair. Presenting a
refresh token that was already rotated revokes the whole grant, so never reuse one
and never retry a rotation with the old value.

## Revocation

    POST {{base_url}}/oauth2/revoke
    Content-Type: application/x-www-form-urlencoded

    token=<access or refresh token>&client_id=<id>

Revocation ends the grant and every token in it, and always answers 200. The
person can also disconnect you in the app, which ends your tokens at once: after
that every call gets 401 and you must start again at Register.

## Errors

| Code | Where | What to do |
| --- | --- | --- |
| invalid_request | any | Fix the request and retry. |
| invalid_client | /oauth2/token | The client_id is unknown; register again. |
| invalid_redirect_uri | /oauth2/register | Use an https or loopback http redirect URI. |
| invalid_client_metadata | /oauth2/register | Fix client_name or drop a secret-based auth method. |
| unauthorized_client | /oauth2/authorize | That client may not use the code flow. |
| unsupported_response_type | /oauth2/authorize | Only response_type=code is offered. |
| invalid_scope | /oauth2/authorize, /oauth2/token | Ask for api.read and/or api.write only. |
| invalid_target | /oauth2/authorize, /oauth2/token | resource must be the origin, the origin with a slash, or the origin plus /mcp. |
| invalid_grant | /oauth2/token | The code or refresh token is expired or used; start again. |
| access_denied | /oauth2/token | The person refused the device request. |
| authorization_pending | /oauth2/token | The person has not decided yet; keep polling after interval. |
| slow_down | /oauth2/token | Poll less often; the interval grew by 5 seconds. |
| expired_token | /oauth2/token | The device code expired; start again. |
| server_error (5xx) | any | Retry with backoff. |

4xx responses are not retried: act on the table. Validation failures on REST
return 422 with a detail naming the rule, such as "payers paid 80.20, total is
84.20".
`

func skillDocument(baseURL string, scopes []string) string {
	document := strings.NewReplacer(
		"{{resource_name}}", resourceName,
		"{{base_url}}", baseURL,
		"{{scopes}}", strings.Join(scopes, " "),
		"{{access_ttl}}", "one hour",
		"{{refresh_ttl}}", "90 days",
	).Replace(skillDocumentTemplate)

	return document
}
