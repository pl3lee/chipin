package shared

import (
	"context"
	"encoding/json"
	"errors"
	errlog "github.com/pl3lee/chipin/api/internal/errlog"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
)

var (
	ErrMissingCredentials   = errors.New("missing credentials")
	ErrAmbiguousCredentials = errors.New("ambiguous credentials")
)

// Credentials are what a request presents: a browser session token or an OAuth
// access token, recognised by its prefix.
type Credentials struct {
	SessionToken string
	AccessToken  string
}

// Principal is the authenticated caller of a request: the person, the session
// when the call came from a browser, and the OAuth grant when it came from an
// agent.
type Principal struct {
	User    domainuser.User
	Session domainsession.Session
	Grant   domainoauth.Grant
}

// ViaAgent reports whether the request authenticated with an OAuth access token
// rather than a browser session, which is what activities record as via_agent.
func (p Principal) ViaAgent() bool {
	return p.Grant.ID != uuid.Nil
}

// SessionOnly reports whether the caller signed in through the browser. Flows
// that need a human, such as approving an agent or deleting the account, require
// it.
func (p Principal) SessionOnly() bool {
	return p.Session.ID != uuid.Nil
}

// HasScope reports whether the caller may do what a scope names. A browser
// session holds every scope; an agent token holds only those it was approved
// for.
func (p Principal) HasScope(scope domainoauth.Scope) bool {
	if !p.ViaAgent() {
		return true
	}

	return p.Grant.Scopes.Has(scope)
}

type principalContextKey struct{}

func withPrincipal(ctx context.Context, principal Principal) context.Context {
	return context.WithValue(ctx, principalContextKey{}, principal)
}

// PrincipalFromContext returns the principal a middleware already resolved.
func PrincipalFromContext(ctx context.Context) (Principal, bool) {
	principal, ok := ctx.Value(principalContextKey{}).(Principal)

	return principal, ok
}

func BearerToken(value string) string {
	const prefix = "Bearer "
	if !strings.HasPrefix(value, prefix) {
		return ""
	}

	return strings.TrimSpace(strings.TrimPrefix(value, prefix))
}

// MixedCredentials splits the Authorization header into the one credential the
// request carries. An access token is recognised by its cia_ prefix.
func MixedCredentials(authorization string) (Credentials, error) {
	token := BearerToken(authorization)
	switch {
	case token == "":
		return Credentials{}, ErrMissingCredentials
	case domainoauth.IsAccessToken(token):
		return Credentials{AccessToken: token}, nil
	default:
		return Credentials{SessionToken: token}, nil
	}
}

// AuthenticateMixed resolves the caller from either a session or an OAuth
// access token. Feature handlers use it when both people and agents may call the
// endpoint.
func AuthenticateMixed(ctx context.Context, authService AuthService, authorization string) (Principal, error) {
	if principal, ok := PrincipalFromContext(ctx); ok {
		return principal, nil
	}

	credentials, err := MixedCredentials(authorization)
	if err != nil {
		return Principal{}, Unauthorized(ErrorKeyMissingCredentials, "missing credentials")
	}

	result, authErr := authService.Authenticate(ctx, authservice.AuthenticateInput{
		SessionToken: credentials.SessionToken,
		AccessToken:  credentials.AccessToken,
	})
	if authErr != nil {
		switch {
		case errors.Is(authErr, domainsession.ErrInvalidSession), errors.Is(authErr, domainoauth.ErrInvalidToken):
			return Principal{}, Unauthorized(ErrorKeyInvalidCredentials, "invalid credentials")
		default:
			return Principal{}, InternalError(ctx, authErr)
		}
	}

	return principalFrom(result), nil
}

// AuthenticateSession resolves the caller and then refuses an agent token: the
// endpoints that change how the account is taken over need the person
// themselves, so an agent can never approve another agent.
func AuthenticateSession(ctx context.Context, authService AuthService, authorization string) (Principal, error) {
	principal, err := AuthenticateMixed(ctx, authService, authorization)
	if err != nil {
		return Principal{}, err
	}
	if principal.ViaAgent() {
		return Principal{}, Forbidden(ErrorKeySessionRequired, "this needs a browser session, not an agent token")
	}

	return principal, nil
}

// AgentScopeMiddleware resolves an OAuth access token once per request and
// enforces the scope of the call: api.read for GET and HEAD, api.write for
// everything else. It leaves session requests and session-only routes to the
// handlers, which answer 403 session_required.
func AgentScopeMiddleware(authService AuthService) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			credentials, err := MixedCredentials(r.Header.Get("Authorization"))
			if err != nil || credentials.AccessToken == "" || !strings.HasPrefix(r.URL.Path, "/v1/") {
				next.ServeHTTP(w, r)
				return
			}

			result, authErr := authService.Authenticate(r.Context(), authservice.AuthenticateInput{AccessToken: credentials.AccessToken})
			if authErr != nil {
				if !errors.Is(authErr, domainoauth.ErrInvalidToken) {
					errlog.LogInternalError(r.Context(), authErr)
				}
				WriteProblem(w, Unauthorized(ErrorKeyInvalidCredentials, "invalid or expired access token"))
				return
			}

			principal := principalFrom(result)
			if !isSessionOnlyRequest(r) {
				needed := domainoauth.ScopeWrite
				if r.Method == http.MethodGet || r.Method == http.MethodHead {
					needed = domainoauth.ScopeRead
				}
				if !principal.HasScope(needed) {
					w.Header().Set("WWW-Authenticate", `Bearer error="insufficient_scope", scope="`+string(needed)+`"`)
					WriteProblem(w, Forbidden(ErrorKeyInsufficientScope, "this token was not approved for "+string(needed)))
					return
				}
			}

			next.ServeHTTP(w, r.WithContext(withPrincipal(r.Context(), principal)))
		})
	}
}

// isSessionOnlyRequest names the routes a token may never complete, so the
// middleware leaves the answer to the handler's session_required check.
func isSessionOnlyRequest(r *http.Request) bool {
	switch {
	case strings.HasPrefix(r.URL.Path, "/v1/oauth/"),
		r.URL.Path == "/v1/auth/logout",
		strings.HasPrefix(r.URL.Path, "/v1/me/sign-in-methods"):
		return true
	case r.Method == http.MethodDelete && r.URL.Path == "/v1/me":
		return true
	default:
		return false
	}
}

// WriteProblem writes an API error response outside Huma, which the router-level
// middlewares and the MCP mount both need.
func WriteProblem(w http.ResponseWriter, statusError huma.StatusError) {
	problem, ok := statusError.(*ErrorModel)
	if !ok {
		problem = newError(statusError.GetStatus(), errorKeyForStatus(statusError.GetStatus()), statusError.Error())
	}

	w.Header().Set("Content-Type", problem.ContentType("application/json"))
	w.WriteHeader(problem.GetStatus())
	_ = json.NewEncoder(w).Encode(problem)
}

func principalFrom(result authservice.AuthenticateOutput) Principal {
	return Principal{
		User:    result.User,
		Session: result.Session,
		Grant:   result.Grant,
	}
}
