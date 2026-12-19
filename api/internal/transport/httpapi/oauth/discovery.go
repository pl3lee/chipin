package oauth

import (
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
)

// SupportedScopes are the scopes this server advertises.
var SupportedScopes = domainoauth.SortedScopeNames()

const resourceName = "ChipIn"

type protectedResourceMetadataBody struct {
	Resource               string   `json:"resource"`
	ResourceName           string   `json:"resource_name"`
	AuthorizationServers   []string `json:"authorization_servers"`
	ScopesSupported        []string `json:"scopes_supported"`
	BearerMethodsSupported []string `json:"bearer_methods_supported"`
}

type authorizationServerMetadataBody struct {
	Issuer                            string   `json:"issuer"`
	AuthorizationEndpoint             string   `json:"authorization_endpoint"`
	TokenEndpoint                     string   `json:"token_endpoint"`
	RegistrationEndpoint              string   `json:"registration_endpoint"`
	DeviceAuthorizationEndpoint       string   `json:"device_authorization_endpoint"`
	RevocationEndpoint                string   `json:"revocation_endpoint"`
	ResponseTypesSupported            []string `json:"response_types_supported"`
	GrantTypesSupported               []string `json:"grant_types_supported"`
	CodeChallengeMethodsSupported     []string `json:"code_challenge_methods_supported"`
	TokenEndpointAuthMethodsSupported []string `json:"token_endpoint_auth_methods_supported"`
	ScopesSupported                   []string `json:"scopes_supported"`
	ClientIDMetadataDocumentSupported bool     `json:"client_id_metadata_document_supported"`
}

func registerDiscoveryRoutes(router chi.Router, handler AgentHandler) {
	router.Get("/.well-known/oauth-protected-resource", handler.protectedResourceMetadata)
	router.Get("/.well-known/oauth-protected-resource/mcp", handler.mcpProtectedResourceMetadata)
	router.Get("/.well-known/oauth-authorization-server", handler.authorizationServerMetadata)
}

func (h AgentHandler) protectedResourceMetadata(w http.ResponseWriter, r *http.Request) {
	origin := h.origin(r)
	writeProtectedResourceMetadata(w, origin, origin, h.scopes)
}

func (h AgentHandler) mcpProtectedResourceMetadata(w http.ResponseWriter, r *http.Request) {
	origin := h.origin(r)
	writeProtectedResourceMetadata(w, origin, origin+"/mcp", h.scopes)
}

// writeProtectedResourceMetadata names the resource and the server that issues
// tokens for it. Both come from the configured public origin: behind the web
// proxy the request Host is the internal API address, which no client can reach.
func writeProtectedResourceMetadata(w http.ResponseWriter, authorizationServer string, resource string, scopes []string) {
	w.Header().Set("Cache-Control", "public, max-age=300")
	writeJSON(w, http.StatusOK, protectedResourceMetadataBody{
		Resource:               resource,
		ResourceName:           resourceName,
		AuthorizationServers:   []string{authorizationServer},
		ScopesSupported:        scopes,
		BearerMethodsSupported: []string{"header"},
	})
}

func (h AgentHandler) authorizationServerMetadata(w http.ResponseWriter, r *http.Request) {
	origin := h.origin(r)

	w.Header().Set("Cache-Control", "public, max-age=300")
	writeJSON(w, http.StatusOK, authorizationServerMetadataBody{
		Issuer:                            origin,
		AuthorizationEndpoint:             origin + "/oauth2/authorize",
		TokenEndpoint:                     origin + "/oauth2/token",
		RegistrationEndpoint:              origin + "/oauth2/register",
		DeviceAuthorizationEndpoint:       origin + "/oauth2/device_authorization",
		RevocationEndpoint:                origin + "/oauth2/revoke",
		ResponseTypesSupported:            []string{"code"},
		GrantTypesSupported:               []string{domainoauth.GrantTypeAuthorizationCode, domainoauth.GrantTypeRefreshToken, domainoauth.GrantTypeDeviceCode},
		CodeChallengeMethodsSupported:     []string{"S256"},
		TokenEndpointAuthMethodsSupported: []string{"none"},
		ScopesSupported:                   h.scopes,
		ClientIDMetadataDocumentSupported: true,
	})
}

// WWWAuthenticateMiddleware adds the protected-resource-metadata challenge to
// every 401: it is how an agent that calls the API without a token finds the
// authorization server. A 401 from /mcp points at the MCP resource.
func WWWAuthenticateMiddleware(baseURL string) func(http.Handler) http.Handler {
	configuredBaseURL := strings.TrimRight(strings.TrimSpace(baseURL), "/")

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			origin := configuredBaseURL
			if origin == "" {
				origin = requestOrigin(r)
			}

			resource := "/.well-known/oauth-protected-resource"
			if r.URL.Path == "/mcp" || strings.HasPrefix(r.URL.Path, "/mcp/") {
				resource = "/.well-known/oauth-protected-resource/mcp"
			}

			next.ServeHTTP(&challengeWriter{
				ResponseWriter: w,
				challenge:      `Bearer resource_metadata="` + origin + resource + `"`,
			}, r)
		})
	}
}

type challengeWriter struct {
	http.ResponseWriter
	challenge   string
	wroteHeader bool
}

// Unwrap lets http.ResponseController reach the underlying writer, which is how
// the MCP stream flushes its events through this wrapper.
func (w *challengeWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

func (w *challengeWriter) WriteHeader(status int) {
	if status == http.StatusUnauthorized && !w.wroteHeader {
		w.wroteHeader = true
		if w.Header().Get("WWW-Authenticate") == "" {
			w.Header().Set("WWW-Authenticate", w.challenge)
		}
	}

	w.ResponseWriter.WriteHeader(status)
}
