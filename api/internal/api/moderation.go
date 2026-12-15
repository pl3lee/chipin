package api

import (
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/pl3lee/chipin/api/internal/domain/moderation"
)

func documentModerationHeader(_ *huma.OpenAPI, operation *huma.Operation) {
	switch operation.Path {
	case "/v1/auth/apple/mobile", "/v1/expenses", "/v1/expenses/{expenseId}",
		"/v1/expenses/{expenseId}/comments", "/v1/friends", "/v1/groups",
		"/v1/groups/{groupId}", "/v1/groups/{groupId}/import", "/v1/groups/{groupId}/members",
		"/v1/me", "/v1/payments", "/v1/payments/{expenseId}", "/v1/people/{personId}":
	default:
		return
	}
	switch operation.Method {
	case http.MethodPost, http.MethodPut, http.MethodPatch:
	default:
		return
	}
	for status, response := range operation.Responses {
		if !strings.HasPrefix(status, "2") {
			continue
		}
		if response.Headers == nil {
			response.Headers = make(map[string]*huma.Param)
		}
		response.Headers[moderation.Header] = &huma.Param{
			Description: "Comma-separated field keys. Present when profanity was masked in the saved text.",
			Schema:      &huma.Schema{Type: huma.TypeString},
		}
	}
}

// Track masking on REST writes without changing the shape of saved resources.
func moderationMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet || r.Method == http.MethodHead ||
			(!strings.HasPrefix(r.URL.Path, "/v1/") && r.URL.Path != "/oauth2/register") {
			next.ServeHTTP(w, r)
			return
		}
		ctx, changes := moderation.Track(r.Context())
		next.ServeHTTP(&moderationResponse{ResponseWriter: w, changes: changes}, r.WithContext(ctx))
	})
}

type moderationResponse struct {
	http.ResponseWriter
	changes *moderation.Changes
	written bool
}

func (w *moderationResponse) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

func (w *moderationResponse) WriteHeader(status int) {
	if !w.written && status >= 200 {
		w.written = true
		if status < 300 {
			if fields := w.changes.Fields(); fields != "" {
				w.Header().Set(moderation.Header, fields)
			}
		}
	}
	w.ResponseWriter.WriteHeader(status)
}

func (w *moderationResponse) Write(body []byte) (int, error) {
	if !w.written {
		w.WriteHeader(http.StatusOK)
	}
	return w.ResponseWriter.Write(body)
}
