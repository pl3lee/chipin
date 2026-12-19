package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"strings"

	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
)

type LocalSessionCreator interface {
	CreateSession(ctx context.Context) (authservice.LocalBypassSession, error)
}

// localAuthBypassMiddleware authenticates API requests that carry no
// credentials as the local auth bypass user, so local development does not need
// Google sign-in. It is only registered when LOCAL_AUTH_BYPASS is enabled, and
// requests that do carry credentials are always left alone.
func localAuthBypassMiddleware(sessions LocalSessionCreator) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !strings.HasPrefix(r.URL.Path, "/v1/") || hasCredentials(r) {
				next.ServeHTTP(w, r)
				return
			}

			localSession, err := sessions.CreateSession(r.Context())
			if err != nil {
				slog.Error("create local auth bypass session", "error", err)
				http.Error(w, "local auth bypass failed", http.StatusInternalServerError)
				return
			}

			r.Header.Set("Authorization", "Bearer "+localSession.Token)
			// The web app stores an Authorization response header as its session
			// cookie, so the browser picks up this session on its first request
			// and then carries it like any other signed-in session.
			w.Header().Set("Authorization", "Bearer "+localSession.Token)

			next.ServeHTTP(w, r)
		})
	}
}

// hasCredentials keeps the bypass from authenticating a request that carries a
// credential of its own, including an agent's OAuth access token.
func hasCredentials(r *http.Request) bool {
	return strings.TrimSpace(r.Header.Get("Authorization")) != ""
}
