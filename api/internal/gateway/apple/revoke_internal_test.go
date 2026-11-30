package apple

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

type trackedBody struct {
	io.Reader
	closed bool
}

func (b *trackedBody) Close() error {
	b.closed = true
	return nil
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(request *http.Request) (*http.Response, error) {
	return f(request)
}

func TestRevokeRefreshTokenClosesTheResponseBody(t *testing.T) {
	t.Parallel()

	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	require.NoError(t, err)
	der, err := x509.MarshalPKCS8PrivateKey(key)
	require.NoError(t, err)

	body := &trackedBody{Reader: strings.NewReader("{}")}
	client := NewClient(Config{
		BundleID:      "app.chipin.mobile",
		KeyID:         "KEY1234567",
		PrivateKeyPEM: string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der})),
		RedirectURL:   "https://chipin.example.test/api/auth/apple/callback",
		ServicesID:    "app.chipin.web",
		TeamID:        "TEAM123456",
	})
	client.httpClient = &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: body}, nil
	})}

	require.NoError(t, client.RevokeRefreshToken(t.Context(), "app.chipin.web", "refresh-token"))
	require.True(t, body.closed)
}
