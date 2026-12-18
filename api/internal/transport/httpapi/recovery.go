package httpapi

import (
	"encoding/json"
	"net/http"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"github.com/pl3lee/chipin/api/internal/errlog"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

// analyticsMiddleware attaches the server's recorder to every request, so the
// 500 path and a recovered panic reach PostHog. It runs outermost, so the
// recovery middleware's own context carries the recorder too.
func analyticsMiddleware(recorder domainanalytics.Recorder) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			next.ServeHTTP(w, r.WithContext(errlog.WithAnalytics(r.Context(), recorder)))
		})
	}
}

// recoveryMiddleware turns a panic in a handler into the same generic 500 a
// handler returns, and reports it as an exception.
func recoveryMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			recovered := recover()
			if recovered == nil {
				return
			}

			sharedapi.LogPanic(r.Context(), recovered)
			writeInternalError(w)
		}()

		next.ServeHTTP(w, r)
	})
}

func writeInternalError(w http.ResponseWriter) {
	body, err := json.Marshal(sharedapi.ErrorModel{
		Status: http.StatusInternalServerError,
		Title:  http.StatusText(http.StatusInternalServerError),
		Detail: http.StatusText(http.StatusInternalServerError),
		Key:    sharedapi.ErrorKeyInternalError,
	})
	if err != nil {
		http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(http.StatusInternalServerError)
	_, _ = w.Write(body)
}
