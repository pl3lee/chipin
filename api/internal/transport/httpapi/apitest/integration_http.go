//go:build integration
// +build integration

package apitest

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"
)

func requestJSON(t *testing.T, client *http.Client, method, url string, body any, out any, opts ...RequestOption) *http.Response {
	t.Helper()

	var reader io.Reader
	if body != nil {
		payload, err := json.Marshal(body)
		require.NoError(t, err)
		reader = bytes.NewReader(payload)
	}

	resp := requestRaw(t, client, method, url, reader, append([]RequestOption{WithHeader("Content-Type", "application/json")}, opts...)...)
	if out != nil {
		defer func() { require.NoError(t, resp.Body.Close()) }()
		require.NoError(t, json.NewDecoder(resp.Body).Decode(out))
	}
	return resp
}

func requestRaw(t *testing.T, client *http.Client, method, url string, body io.Reader, opts ...RequestOption) *http.Response {
	t.Helper()

	if client == nil {
		client = http.DefaultClient
	}

	req, err := http.NewRequest(method, url, body)
	require.NoError(t, err)
	for _, opt := range opts {
		opt(req)
	}

	resp, err := client.Do(req)
	require.NoError(t, err)
	return resp
}
