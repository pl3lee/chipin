// Package mcp mounts the ChipIn MCP server on the API's chi router, outside
// Huma like the OAuth endpoints. Every request authenticates with an OAuth
// access token; browser sessions and API keys are not accepted here.
package mcp

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	mcpserver "github.com/pl3lee/chipin/api/internal/mcp"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
)

const Path = "/mcp"

// RegisterRoutes mounts the MCP server at /mcp. The 401 challenge header comes
// from the router-wide WWWAuthenticateMiddleware, which names the MCP resource
// metadata, so an agent without a token discovers the server and signs its person
// in by itself.
func RegisterRoutes(router chi.Router, authService sharedapi.AuthService, services mcpserver.Services) {
	server := mcpserver.NewServer(services)
	handler := sdk.NewStreamableHTTPHandler(
		func(*http.Request) *sdk.Server { return server },
		&sdk.StreamableHTTPOptions{Stateless: true},
	)
	authenticated := authenticate(authService, handler)
	router.Handle(Path, authenticated)
	router.Handle(Path+"/*", authenticated)
}

// authenticate accepts only a ChipIn OAuth access token, sent as an
// Authorization bearer value, and hands the tool handlers the person and scopes
// it acts with.
func authenticate(authService sharedapi.AuthService, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		credential := sharedapi.BearerToken(r.Header.Get("Authorization"))
		if !domainoauth.IsAccessToken(credential) {
			writeUnauthorized(w, "send an OAuth access token as Authorization: Bearer cia_...")
			return
		}

		result, err := authService.Authenticate(r.Context(), authservice.AuthenticateInput{AccessToken: credential})
		if err != nil {
			writeUnauthorized(w, "invalid or expired access token")
			return
		}

		principal := mcpserver.Principal{User: result.User, Scopes: result.Grant.Scopes}
		next.ServeHTTP(w, r.WithContext(mcpserver.WithPrincipal(r.Context(), principal)))
	})
}

func writeUnauthorized(w http.ResponseWriter, detail string) {
	sharedapi.WriteProblem(w, sharedapi.Unauthorized(sharedapi.ErrorKeyInvalidCredentials, detail))
}
