package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
)

const (
	logBodyLimit     = 16 * 1024
	redactedLogValue = "[REDACTED]"
)

var logTokenPathPattern = regexp.MustCompile(`(^|/)(clm_|cla_|cik_|reg_)[A-Za-z0-9._-]+`)

// requestBodyOmittedPaths hold a credential the log must never see, not even
// redacted key by key: the App Review sign-in posts a password next to an
// address, and both are worse than useless in a log. The handler still reads
// the body; only its copy is skipped.
var requestBodyOmittedPaths = map[string]struct{}{
	"/v1/auth/review/session": {},
}

func omitsLoggedRequestBody(path string) bool {
	_, ok := requestBodyOmittedPaths[path]
	return ok
}

// redactLogPath masks credentials that travel in the path rather than in a body
// or query, such as the claim attempt token in
// /v1/agent/claims/{claim_attempt_token}/complete.
func redactLogPath(path string) string {
	return logTokenPathPattern.ReplaceAllString(path, "${1}${2}"+redactedLogValue)
}

func requestLoggingMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/healthz" {
			next.ServeHTTP(w, r)
			return
		}

		start := time.Now()
		var requestBody []byte
		requestBodyTruncated := false
		if !omitsLoggedRequestBody(r.URL.Path) {
			requestBody, requestBodyTruncated = captureRequestBody(r)
		}
		recorder := &responseRecorder{ResponseWriter: w}
		next.ServeHTTP(recorder, r)

		status := recorder.status
		if status == 0 {
			status = http.StatusOK
		}

		route := chi.RouteContext(r.Context()).RoutePattern()
		if route == "" {
			route = r.URL.Path
		}

		responseBody := normalizeLogBody(recorder.Header().Get("Content-Type"), recorder.body.Bytes())
		attrs := []any{
			"method", r.Method,
			"route", redactLogPath(route),
			"path", redactLogPath(r.URL.Path),
			"status", status,
			"duration_ms", time.Since(start).Milliseconds(),
			"request_body", normalizeLogBody(r.Header.Get("Content-Type"), requestBody),
			"query_params", redactQueryParams(r.URL.Query()),
			"response_body", responseBody,
		}
		if requestBodyTruncated {
			attrs = append(attrs, "request_body_truncated", true)
		}
		if recorder.bodyTruncated {
			attrs = append(attrs, "response_body_truncated", true)
		}

		switch {
		case status >= http.StatusInternalServerError:
			slog.ErrorContext(r.Context(), "HTTP request completed", attrs...)
		case status >= http.StatusBadRequest:
			slog.WarnContext(r.Context(), "HTTP request completed", attrs...)
		default:
			slog.InfoContext(r.Context(), "HTTP request completed", attrs...)
		}

		if status == http.StatusInternalServerError {
			errorAttrs := append([]any{}, attrs...)
			errorAttrs = append(errorAttrs, "error", extractErrorMessage(responseBody))
			slog.ErrorContext(r.Context(), "HTTP request failed", errorAttrs...)
		}
	})
}

type responseRecorder struct {
	http.ResponseWriter
	status        int
	body          bytes.Buffer
	bodyTruncated bool
}

func (r *responseRecorder) WriteHeader(status int) {
	if r.status != 0 {
		return
	}
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

func (r *responseRecorder) Write(body []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	n, err := r.ResponseWriter.Write(body)
	r.capture(body[:n])
	return n, err
}

func (r *responseRecorder) Unwrap() http.ResponseWriter {
	return r.ResponseWriter
}

func (r *responseRecorder) capture(body []byte) {
	remaining := logBodyLimit - r.body.Len()
	if remaining <= 0 {
		if len(body) > 0 {
			r.bodyTruncated = true
		}
		return
	}

	if len(body) > remaining {
		r.body.Write(body[:remaining])
		r.bodyTruncated = true
		return
	}

	r.body.Write(body)
}

// replayBody gives the handler the bytes the logger read plus the rest of the
// stream, and still closes the underlying request body.
type replayBody struct {
	io.Reader
	io.Closer
}

func captureRequestBody(r *http.Request) ([]byte, bool) {
	if r.Body == nil || r.Body == http.NoBody {
		return nil, false
	}

	body := r.Body
	captured, _ := io.ReadAll(io.LimitReader(body, logBodyLimit+1))
	r.Body = &replayBody{Reader: io.MultiReader(bytes.NewReader(captured), body), Closer: body}

	return capturedLogBody(captured)
}

func capturedLogBody(body []byte) ([]byte, bool) {
	if len(body) > logBodyLimit {
		return body[:logBodyLimit], true
	}
	return body, false
}

func normalizeLogBody(contentType string, body []byte) any {
	if len(body) == 0 {
		return nil
	}

	body = bytes.TrimSpace(body)
	if len(body) == 0 {
		return nil
	}

	var parsed any
	if err := json.Unmarshal(body, &parsed); err == nil {
		return redactValue(parsed)
	}

	mediaType, _, mediaErr := mime.ParseMediaType(contentType)
	if mediaErr != nil || mediaType == "" || isJSONLogMediaType(mediaType) {
		return unparsedLogBody(len(body))
	}

	// OAuth token requests post form-encoded secrets (claim_token), so redact
	// them by key instead of logging the body verbatim.
	if mediaType == "application/x-www-form-urlencoded" {
		return redactFormBody(body)
	}

	if utf8.Valid(body) {
		return string(body)
	}
	return string(bytes.ToValidUTF8(body, []byte("\uFFFD")))
}

func isJSONLogMediaType(mediaType string) bool {
	return mediaType == "application/json" || strings.HasSuffix(mediaType, "+json")
}

// unparsedLogBody stands in for a body that could not be parsed, so text that
// structured redaction would have removed never reaches the log.
func unparsedLogBody(size int) string {
	return fmt.Sprintf("[unparsed body omitted, %d bytes]", size)
}

func redactFormBody(body []byte) any {
	values, err := url.ParseQuery(string(body))
	if err != nil {
		return unparsedLogBody(len(body))
	}

	redacted := make(map[string]string, len(values))
	for key, items := range values {
		if isSensitiveLogKey(key) {
			redacted[key] = redactedLogValue
			continue
		}

		redacted[key] = strings.Join(items, ", ")
	}

	return redacted
}

func redactQueryParams(query map[string][]string) map[string][]string {
	if len(query) == 0 {
		return map[string][]string{}
	}

	redacted := make(map[string][]string, len(query))
	for key, values := range query {
		if isSensitiveLogKey(key) {
			redacted[key] = []string{redactedLogValue}
			continue
		}

		copied := make([]string, len(values))
		copy(copied, values)
		redacted[key] = copied
	}
	return redacted
}

func redactValue(value any) any {
	switch typed := value.(type) {
	case map[string]any:
		redacted := make(map[string]any, len(typed))
		for key, item := range typed {
			if isSensitiveLogKey(key) {
				redacted[key] = redactedLogValue
				continue
			}
			redacted[key] = redactValue(item)
		}
		return redacted
	case []any:
		redacted := make([]any, len(typed))
		for i, item := range typed {
			redacted[i] = redactValue(item)
		}
		return redacted
	default:
		return value
	}
}

func isSensitiveLogKey(key string) bool {
	normalized := strings.NewReplacer("-", "", "_", "").Replace(strings.ToLower(key))
	switch normalized {
	case "apikey",
		"authorization",
		"xapikey",
		"identitytoken",
		"authorizationcode",
		"nonce",
		"webstate",
		"invite",
		"token",
		"sessiontoken",
		"accesstoken",
		"refreshtoken",
		"idtoken",
		"claimtoken",
		"claimattempttoken",
		"verificationuri",
		"verificationuricomplete",
		"secret",
		"clientsecret",
		"password",
		"code",
		"usercode",
		"state",
		"returnto":
		return true
	default:
		return false
	}
}

func extractErrorMessage(body any) any {
	bodyMap, ok := body.(map[string]any)
	if !ok {
		return body
	}

	if key, ok := bodyMap["key"].(string); ok && key != "" {
		if detail, ok := bodyMap["detail"].(string); ok && detail != "" {
			return key + ": " + detail
		}
		return key
	}

	if detail, ok := bodyMap["detail"].(string); ok && detail != "" {
		return detail
	}

	return body
}
