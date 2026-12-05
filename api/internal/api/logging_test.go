package api

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
	"github.com/stretchr/testify/require"
)

var ignoreDurationMS = cmpopts.IgnoreMapEntries(func(key string, _ any) bool {
	return key == "duration_ms"
})

func TestRequestLoggingMiddlewareLogsConciseMessageAndAttrs(t *testing.T) {
	handler := newCaptureHandler()

	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() {
		slog.SetDefault(previousDefault)
	})

	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Get("/v1/expense-tags", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodGet, "/v1/expense-tags", nil)
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	require.Equal(t, http.StatusOK, rec.Code)

	records := handler.Records()
	require.Len(t, records, 1)

	record := records[0]
	require.Contains(t, record.Attrs, "duration_ms")
	require.NotContains(t, record.Attrs, "trace_id")
	require.NotContains(t, record.Attrs, "span_id")
	require.Empty(t, cmp.Diff(capturedRecord{
		Level:   slog.LevelInfo,
		Message: "HTTP request completed",
		Attrs: map[string]any{
			"method":        http.MethodGet,
			"path":          "/v1/expense-tags",
			"query_params":  map[string][]string{},
			"route":         "/v1/expense-tags",
			"request_body":  nil,
			"response_body": nil,
			"status":        int64(http.StatusOK),
		},
	}, record, ignoreDurationMS))
}

func TestRequestLoggingMiddlewareLogsStructuredRequestQueryAndResponseBodies(t *testing.T) {
	handler := newCaptureHandler()

	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() {
		slog.SetDefault(previousDefault)
	})

	var handlerBody string
	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Post("/v1/expense-tags", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		handlerBody = string(body)

		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"tag-1","name":"Coffee"}`))
	})

	req := httptest.NewRequest(http.MethodPost, "/v1/expense-tags?tag=coffee&tag=work&sort=asc", strings.NewReader(`{"name":"Coffee","nested":{"enabled":true}}`))
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	require.Equal(t, http.StatusOK, rec.Code)
	require.JSONEq(t, `{"name":"Coffee","nested":{"enabled":true}}`, handlerBody)

	records := handler.Records()
	require.Len(t, records, 1)

	record := records[0]
	require.Contains(t, record.Attrs, "duration_ms")
	require.Empty(t, cmp.Diff(capturedRecord{
		Level:   slog.LevelInfo,
		Message: "HTTP request completed",
		Attrs: map[string]any{
			"method":       http.MethodPost,
			"path":         "/v1/expense-tags",
			"query_params": map[string][]string{"tag": {"coffee", "work"}, "sort": {"asc"}},
			"route":        "/v1/expense-tags",
			"request_body": map[string]any{
				"name":   "Coffee",
				"nested": map[string]any{"enabled": true},
			},
			"response_body": map[string]any{"id": "tag-1", "name": "Coffee"},
			"status":        int64(http.StatusOK),
		},
	}, record, ignoreDurationMS))
}

func TestRequestLoggingMiddlewareRedactsSensitiveMetadata(t *testing.T) {
	handler := newCaptureHandler()

	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() {
		slog.SetDefault(previousDefault)
	})

	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Post("/oauth2/register", func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"client_secret":"secret","keep":"visible"}`))
	})

	req := httptest.NewRequest(http.MethodPost, "/oauth2/register?code=oauth-code&state=oauth-state&name=cli", strings.NewReader(`{"token":"session-token","nested":{"client_secret":"secret","keep":"visible"},"items":[{"client_secret":"secret"}]}`))
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	require.Equal(t, http.StatusOK, rec.Code)

	records := handler.Records()
	require.Len(t, records, 1)

	record := records[0]
	require.Contains(t, record.Attrs, "duration_ms")
	require.Empty(t, cmp.Diff(capturedRecord{
		Level:   slog.LevelInfo,
		Message: "HTTP request completed",
		Attrs: map[string]any{
			"method": http.MethodPost,
			"path":   "/oauth2/register",
			"query_params": map[string][]string{
				"code":  {redactedLogValue},
				"name":  {"cli"},
				"state": {redactedLogValue},
			},
			"route": "/oauth2/register",
			"request_body": map[string]any{
				"token": redactedLogValue,
				"nested": map[string]any{
					"client_secret": redactedLogValue,
					"keep":          "visible",
				},
				"items": []any{
					map[string]any{"client_secret": redactedLogValue},
				},
			},
			"response_body": map[string]any{"client_secret": redactedLogValue, "keep": "visible"},
			"status":        int64(http.StatusOK),
		},
	}, record, ignoreDurationMS))
}

func TestRequestLoggingMiddlewareRedactsAppleSignInCredentials(t *testing.T) {
	handler := newCaptureHandler()

	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() {
		slog.SetDefault(previousDefault)
	})

	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Post("/v1/auth/apple/mobile", func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"session_token":"session-token"}`))
	})

	req := httptest.NewRequest(http.MethodPost, "/v1/auth/apple/mobile?nonce=raw-nonce&invite=invite-token&web_state=web-state",
		strings.NewReader(`{"identity_token":"apple-identity-token","authorization_code":"authorization-code","nonce":"raw-nonce","name":"Ada Lovelace","invite":"invite-token"}`))
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	require.Equal(t, http.StatusOK, rec.Code)

	records := handler.Records()
	require.Len(t, records, 1)

	require.Empty(t, cmp.Diff(capturedRecord{
		Level:   slog.LevelInfo,
		Message: "HTTP request completed",
		Attrs: map[string]any{
			"method": http.MethodPost,
			"path":   "/v1/auth/apple/mobile",
			"query_params": map[string][]string{
				"invite":    {redactedLogValue},
				"nonce":     {redactedLogValue},
				"web_state": {redactedLogValue},
			},
			"route": "/v1/auth/apple/mobile",
			"request_body": map[string]any{
				"authorization_code": redactedLogValue,
				"identity_token":     redactedLogValue,
				"invite":             redactedLogValue,
				"name":               "Ada Lovelace",
				"nonce":              redactedLogValue,
			},
			"response_body": map[string]any{"session_token": redactedLogValue},
			"status":        int64(http.StatusOK),
		},
	}, records[0], ignoreDurationMS))
}

func TestRequestLoggingMiddlewareOmitsTheReviewSignInBody(t *testing.T) {
	const body = `{"email":"review@example.com","password":"review-password"}`

	for _, path := range []string{
		"/v1/auth/review/session",
		"/v1/auth/review/session/",
		"//v1/auth/review/session",
		"/v1/AUTH/Review/Session",
	} {
		t.Run(path, func(t *testing.T) {
			handler := newCaptureHandler()
			previousDefault := slog.Default()
			slog.SetDefault(slog.New(handler))
			t.Cleanup(func() { slog.SetDefault(previousDefault) })

			var handlerBody string
			router := chi.NewRouter()
			router.Use(requestLoggingMiddleware)
			router.Post("/*", func(w http.ResponseWriter, r *http.Request) {
				read, err := io.ReadAll(r.Body)
				require.NoError(t, err)
				handlerBody = string(read)
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"session_token":"session-token"}`))
			})

			req := httptest.NewRequest(http.MethodPost, "/v1/auth/review/session", strings.NewReader(body))
			req.URL.Path = path
			router.ServeHTTP(httptest.NewRecorder(), req)

			require.Equal(t, body, handlerBody)

			records := handler.Records()
			require.Len(t, records, 1)
			require.Nil(t, records[0].Attrs["request_body"])
		})
	}
}

func TestRequestLoggingMiddlewareKeepsTheBodyOfAnotherRoute(t *testing.T) {
	handler := newCaptureHandler()
	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() { slog.SetDefault(previousDefault) })

	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Post("/*", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})

	req := httptest.NewRequest(http.MethodPost, "/v1/auth/google/callback", strings.NewReader("code=abc"))
	router.ServeHTTP(httptest.NewRecorder(), req)

	records := handler.Records()
	require.Len(t, records, 1)
	require.NotNil(t, records[0].Attrs["request_body"])
}

func TestRequestLoggingMiddlewareRedactsDeviceCeremonySecrets(t *testing.T) {
	handler := newCaptureHandler()

	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() {
		slog.SetDefault(previousDefault)
	})

	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Post("/oauth2/device_authorization", func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"device_code":"device-secret","user_code":"BCDF-GHJK","verification_uri":"https://app.test/device","verification_uri_complete":"https://app.test/device?user_code=BCDF-GHJK"}`))
	})
	router.Post("/oauth2/token", func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"access_token":"cia_secret","refresh_token":"cir_secret","token_type":"Bearer"}`))
	})
	router.Post("/v1/oauth/connections/{connectionId}", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})

	start := httptest.NewRequest(http.MethodPost, "/oauth2/device_authorization",
		strings.NewReader(`{"client_id":"cic_secret","scope":"api.read"}`))
	start.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(httptest.NewRecorder(), start)

	poll := httptest.NewRequest(http.MethodPost, "/oauth2/token",
		strings.NewReader("grant_type=urn:ietf:params:oauth:grant-type:device_code&device_code=device-secret&code_verifier=verifier-secret"))
	poll.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	router.ServeHTTP(httptest.NewRecorder(), poll)

	disconnect := httptest.NewRequest(http.MethodPost, "/v1/oauth/connections/cia_secret", nil)
	router.ServeHTTP(httptest.NewRecorder(), disconnect)

	records := handler.Records()
	require.Len(t, records, 3)

	require.Empty(t, cmp.Diff(map[string]any{
		"client_id": "cic_secret",
		"scope":     "api.read",
	}, records[0].Attrs["request_body"]))
	require.Empty(t, cmp.Diff(map[string]any{
		"device_code":               redactedLogValue,
		"user_code":                 redactedLogValue,
		"verification_uri":          redactedLogValue,
		"verification_uri_complete": redactedLogValue,
	}, records[0].Attrs["response_body"]))

	require.Empty(t, cmp.Diff(map[string]string{
		"grant_type":    "urn:ietf:params:oauth:grant-type:device_code",
		"device_code":   redactedLogValue,
		"code_verifier": redactedLogValue,
	}, records[1].Attrs["request_body"]))
	require.Empty(t, cmp.Diff(map[string]any{
		"access_token":  redactedLogValue,
		"refresh_token": redactedLogValue,
		"token_type":    "Bearer",
	}, records[1].Attrs["response_body"]))

	require.Equal(t, "/v1/oauth/connections/cia_"+redactedLogValue, records[2].Attrs["path"])
	require.Equal(t, "/v1/oauth/connections/{connectionId}", records[2].Attrs["route"])
}

func TestRequestLoggingMiddlewareTruncatesLargeBodies(t *testing.T) {
	handler := newCaptureHandler()

	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() {
		slog.SetDefault(previousDefault)
	})

	largeRequestBody := strings.Repeat("r", logBodyLimit+10)
	largeResponseBody := strings.Repeat("s", logBodyLimit+20)
	var handlerBody string

	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Post("/v1/import", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		handlerBody = string(body)
		w.Header().Set("Content-Type", "text/plain")
		_, _ = w.Write([]byte(largeResponseBody))
	})

	req := httptest.NewRequest(http.MethodPost, "/v1/import", strings.NewReader(largeRequestBody))
	req.Header.Set("Content-Type", "text/plain")
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, largeRequestBody, handlerBody)

	records := handler.Records()
	require.Len(t, records, 1)

	record := records[0]
	require.Contains(t, record.Attrs, "duration_ms")
	require.Empty(t, cmp.Diff(capturedRecord{
		Level:   slog.LevelInfo,
		Message: "HTTP request completed",
		Attrs: map[string]any{
			"method":                  http.MethodPost,
			"path":                    "/v1/import",
			"query_params":            map[string][]string{},
			"request_body":            strings.Repeat("r", logBodyLimit),
			"request_body_truncated":  true,
			"response_body":           strings.Repeat("s", logBodyLimit),
			"response_body_truncated": true,
			"route":                   "/v1/import",
			"status":                  int64(http.StatusOK),
		},
	}, record, ignoreDurationMS))
}

func TestRequestLoggingMiddlewareStreamsLargeRequestBodyToHandler(t *testing.T) {
	handler := newCaptureHandler()

	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() {
		slog.SetDefault(previousDefault)
	})

	requestBody := strings.Repeat("r", logBodyLimit*4)
	body := &countingReadCloser{reader: strings.NewReader(requestBody)}
	var readsBeforeHandler int
	var handlerBody string

	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Post("/v1/import", func(w http.ResponseWriter, r *http.Request) {
		readsBeforeHandler = body.read
		copied, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		handlerBody = string(copied)
		w.WriteHeader(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodPost, "/v1/import", body)
	req.Header.Set("Content-Type", "text/plain")
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, requestBody, handlerBody)
	require.LessOrEqual(t, readsBeforeHandler, logBodyLimit+1)

	records := handler.Records()
	require.Len(t, records, 1)

	logged, ok := records[0].Attrs["request_body"].(string)
	require.True(t, ok)
	require.Len(t, logged, logBodyLimit)
	require.Equal(t, true, records[0].Attrs["request_body_truncated"])
}

func TestRequestLoggingMiddlewareOmitsUnparsableJSONBody(t *testing.T) {
	handler := newCaptureHandler()

	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() {
		slog.SetDefault(previousDefault)
	})

	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Post("/oauth2/register", func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		w.WriteHeader(http.StatusBadRequest)
	})

	requestBody := `{"name":"Claude Code","token":"session-token"`
	req := httptest.NewRequest(http.MethodPost, "/oauth2/register", strings.NewReader(requestBody))
	req.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(httptest.NewRecorder(), req)

	records := handler.Records()
	require.Len(t, records, 1)

	logged, ok := records[0].Attrs["request_body"].(string)
	require.True(t, ok)
	require.Equal(t, "[unparsed body omitted, 45 bytes]", logged)
	require.NotContains(t, logged, "session-token")
}

func TestRequestLoggingMiddlewareLogsSeparateUnhandledErrorRecordFor500(t *testing.T) {
	handler := newCaptureHandler()

	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() {
		slog.SetDefault(previousDefault)
	})

	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Get("/v1/expense-tags", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/problem+json")
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`{"title":"Internal Server Error","status":500,"detail":"Internal Server Error","key":"internal_error"}`))
	})

	req := httptest.NewRequest(http.MethodGet, "/v1/expense-tags", nil)
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	require.Equal(t, http.StatusInternalServerError, rec.Code)

	records := handler.Records()
	require.Len(t, records, 2)

	completed := records[0]
	failed := records[1]
	require.Contains(t, completed.Attrs, "duration_ms")
	require.Contains(t, failed.Attrs, "duration_ms")

	responseBody := map[string]any{
		"title":  "Internal Server Error",
		"status": float64(http.StatusInternalServerError),
		"detail": "Internal Server Error",
		"key":    "internal_error",
	}
	requestAttrs := map[string]any{
		"method":        http.MethodGet,
		"path":          "/v1/expense-tags",
		"query_params":  map[string][]string{},
		"request_body":  nil,
		"response_body": responseBody,
		"route":         "/v1/expense-tags",
		"status":        int64(http.StatusInternalServerError),
	}
	require.Empty(t, cmp.Diff(capturedRecord{
		Level:   slog.LevelError,
		Message: "HTTP request completed",
		Attrs:   requestAttrs,
	}, completed, ignoreDurationMS))

	failedAttrs := map[string]any{}
	for key, value := range requestAttrs {
		failedAttrs[key] = value
	}
	failedAttrs["error"] = "internal_error: Internal Server Error"
	require.Empty(t, cmp.Diff(capturedRecord{
		Level:   slog.LevelError,
		Message: "HTTP request failed",
		Attrs:   failedAttrs,
	}, failed, ignoreDurationMS))
}

func TestRequestLoggingMiddlewareSkipsHealthz(t *testing.T) {
	handler := newCaptureHandler()

	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() {
		slog.SetDefault(previousDefault)
	})

	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	require.Equal(t, http.StatusOK, rec.Code)
	require.Empty(t, handler.Records())
}

type countingReadCloser struct {
	reader io.Reader
	read   int
}

func (c *countingReadCloser) Read(p []byte) (int, error) {
	n, err := c.reader.Read(p)
	c.read += n

	return n, err
}

func (c *countingReadCloser) Close() error {
	return nil
}

type capturedRecord struct {
	Level   slog.Level
	Message string
	Attrs   map[string]any
}

type captureHandler struct {
	mu      sync.Mutex
	records []capturedRecord
}

func newCaptureHandler() *captureHandler {
	return &captureHandler{}
}

func (h *captureHandler) Enabled(context.Context, slog.Level) bool {
	return true
}

func (h *captureHandler) Handle(_ context.Context, record slog.Record) error {
	attrs := make(map[string]any, record.NumAttrs())
	record.Attrs(func(attr slog.Attr) bool {
		attrs[attr.Key] = attr.Value.Any()
		return true
	})

	h.mu.Lock()
	defer h.mu.Unlock()
	h.records = append(h.records, capturedRecord{
		Level:   record.Level,
		Message: record.Message,
		Attrs:   attrs,
	})
	return nil
}

func (h *captureHandler) WithAttrs([]slog.Attr) slog.Handler {
	return h
}

func (h *captureHandler) WithGroup(string) slog.Handler {
	return h
}

func (h *captureHandler) Records() []capturedRecord {
	h.mu.Lock()
	defer h.mu.Unlock()

	records := make([]capturedRecord, len(h.records))
	copy(records, h.records)
	return records
}

func TestRequestLoggingMiddlewareRedactsTheConsentRedirect(t *testing.T) {
	handler := newCaptureHandler()

	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() {
		slog.SetDefault(previousDefault)
	})

	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Post("/v1/oauth/authorization-requests/{requestId}/decision", func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"redirect_to":"https://claude.ai/callback?code=secret-code&state=secret-state"}`))
	})

	req := httptest.NewRequest(http.MethodPost, "/v1/oauth/authorization-requests/0195df03-b401-7000-8000-000000000001/decision",
		strings.NewReader(`{"approve":true}`))
	req.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(httptest.NewRecorder(), req)

	records := handler.Records()
	require.Len(t, records, 1)

	require.Empty(t, cmp.Diff(map[string]any{
		"redirect_to": redactedLogValue,
	}, records[0].Attrs["response_body"]))
}
