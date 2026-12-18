package mcp

import (
	"context"
	"errors"

	"github.com/google/uuid"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

var errNoPrincipal = agentError{errors.New("this tool must be called over an authenticated MCP connection")}

type principalContextKey struct{}

// Principal is the person an MCP request acts as and the scopes the access
// token was approved for.
type Principal struct {
	User   domainuser.User
	Scopes domainoauth.ScopeSet
}

// WithPrincipal stores the caller of an MCP request. The HTTP layer that mounts
// this server calls it once per request, so every tool call made by that request
// acts as that person with those scopes.
func WithPrincipal(ctx context.Context, principal Principal) context.Context {
	return context.WithValue(ctx, principalContextKey{}, principal)
}

func PrincipalFromContext(ctx context.Context) (Principal, error) {
	return principalFromContext(ctx)
}

func principalFromContext(ctx context.Context) (Principal, error) {
	principal, ok := ctx.Value(principalContextKey{}).(Principal)
	if !ok || principal.User.ID == uuid.Nil {
		return Principal{}, errNoPrincipal
	}

	return principal, nil
}
