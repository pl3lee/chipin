package apitest

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type RequestOption func(*http.Request)

func WithHeader(key, value string) RequestOption {
	return func(req *http.Request) {
		req.Header.Set(key, value)
	}
}

func DoJSON(t *testing.T, handler http.Handler, method, path string, body any, out any, opts ...RequestOption) *http.Response {
	t.Helper()

	var reader io.Reader
	if body != nil {
		payload, err := json.Marshal(body)
		require.NoError(t, err)
		reader = bytes.NewReader(payload)
	}

	req := httptest.NewRequest(method, path, reader)
	req.Header.Set("Content-Type", "application/json")
	for _, opt := range opts {
		opt(req)
	}

	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	resp := rec.Result()
	if out != nil {
		defer func() { require.NoError(t, resp.Body.Close()) }()
		require.NoError(t, json.NewDecoder(resp.Body).Decode(out))
	}
	return resp
}

func DoRaw(t *testing.T, handler http.Handler, method, path string, body io.Reader, opts ...RequestOption) *http.Response {
	t.Helper()

	req := httptest.NewRequest(method, path, body)
	for _, opt := range opts {
		opt(req)
	}

	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec.Result()
}

func AssertStatus(t *testing.T, resp *http.Response, expected int) {
	t.Helper()
	defer func() { assert.NoError(t, resp.Body.Close()) }()
	assert.Equal(t, expected, resp.StatusCode)
}

func DecodeJSON[T any](t *testing.T, resp *http.Response) T {
	t.Helper()

	defer func() { require.NoError(t, resp.Body.Close()) }()

	var out T
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&out))
	return out
}
