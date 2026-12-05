package clientdocument

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
)

type documentOptions struct {
	body    string
	status  int
	headers map[string]string
}

// newDocumentServer serves one metadata document. The body may name the
// server's own client id URL as {{ID}}.
func newDocumentServer(t *testing.T, options documentOptions) *httptest.Server {
	t.Helper()

	status := options.status
	if status == 0 {
		status = http.StatusOK
	}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		clientID := "http://" + r.Host + "/client.json"
		for key, value := range options.headers {
			w.Header().Set(key, value)
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(strings.ReplaceAll(options.body, "{{ID}}", clientID)))
	}))
	t.Cleanup(server.Close)

	return server
}

func TestFetchValidDocument(t *testing.T) {
	t.Parallel()

	server := newDocumentServer(t, documentOptions{
		body: `{
			"client_id": "{{ID}}",
			"client_name": "Claude Code",
			"client_uri": "https://claude.ai",
			"redirect_uris": ["https://claude.ai/callback"],
			"token_endpoint_auth_method": "none"
		}`,
		headers: map[string]string{"Cache-Control": "max-age=600"},
	})

	fetched, err := NewGateway("test").Fetch(context.Background(), server.URL+"/client.json")
	if err != nil {
		t.Fatalf("Fetch: %v", err)
	}
	if fetched.Document.ClientName != "Claude Code" {
		t.Fatalf("client name = %q", fetched.Document.ClientName)
	}
	if len(fetched.Document.RedirectURIs) != 1 {
		t.Fatalf("redirect uris = %v", fetched.Document.RedirectURIs)
	}
	if fetched.CacheAge != 10*time.Minute {
		t.Fatalf("cache age = %s, want 10m", fetched.CacheAge)
	}
}

func TestFetchRefusesBadDocuments(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name   string
		body   string
		status int
	}{
		{name: "client id mismatch", body: `{"client_id":"http://elsewhere/client.json","client_name":"X","redirect_uris":["https://x.example/cb"]}`},
		{name: "no name", body: `{"client_id":"{{ID}}","client_name":"","redirect_uris":["https://x.example/cb"]}`},
		{name: "no redirect uris", body: `{"client_id":"{{ID}}","client_name":"X"}`},
		{name: "bad redirect uri", body: `{"client_id":"{{ID}}","client_name":"X","redirect_uris":["javascript:alert(1)"]}`},
		{name: "secret auth method", body: `{"client_id":"{{ID}}","client_name":"X","redirect_uris":["https://x.example/cb"],"token_endpoint_auth_method":"client_secret_basic"}`},
		{name: "not json", body: "not json"},
		{name: "server error", body: "{}", status: http.StatusInternalServerError},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			server := newDocumentServer(t, documentOptions{body: test.body, status: test.status})
			_, err := NewGateway("test").Fetch(context.Background(), server.URL+"/client.json")
			if !errors.Is(err, domainoauth.ErrInvalidClientDocument) {
				t.Fatalf("Fetch err = %v, want ErrInvalidClientDocument", err)
			}
		})
	}
}

func TestFetchRefusesDocumentOverTheSizeCap(t *testing.T) {
	t.Parallel()

	server := newDocumentServer(t, documentOptions{body: strings.Repeat("x", MaxDocumentBytes+1)})

	_, err := NewGateway("test").Fetch(context.Background(), server.URL+"/client.json")
	if !errors.Is(err, domainoauth.ErrInvalidClientDocument) {
		t.Fatalf("Fetch err = %v, want ErrInvalidClientDocument", err)
	}
}

func TestFetchRefusesNonDocumentClientID(t *testing.T) {
	t.Parallel()

	tests := []string{
		"cic_0123456789",
		"https://app.example.com",
		"https://app.example.com/",
		"http://app.example.com/client.json",
	}

	for _, clientID := range tests {
		t.Run(clientID, func(t *testing.T) {
			t.Parallel()

			_, err := NewGateway("test").Fetch(context.Background(), clientID)
			if !errors.Is(err, domainoauth.ErrInvalidClientID) {
				t.Fatalf("Fetch(%q) err = %v, want ErrInvalidClientID", clientID, err)
			}
		})
	}
}

func TestFetchRefusesCrossHostRedirect(t *testing.T) {
	t.Parallel()

	target := newDocumentServer(t, documentOptions{
		body: `{"client_id":"{{ID}}","client_name":"X","redirect_uris":["https://x.example/cb"]}`,
	})
	redirector := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL+r.URL.Path, http.StatusFound)
	}))
	t.Cleanup(redirector.Close)

	_, err := NewGateway("test").Fetch(context.Background(), redirector.URL+"/client.json")
	if err == nil {
		t.Fatal("Fetch followed a redirect to another host")
	}
}

func TestFetchRefusesLoopbackInProduction(t *testing.T) {
	t.Parallel()

	server := newDocumentServer(t, documentOptions{
		body: `{"client_id":"{{ID}}","client_name":"X","redirect_uris":["https://x.example/cb"]}`,
	})

	_, err := NewGateway("production").Fetch(context.Background(), server.URL+"/client.json")
	if err == nil {
		t.Fatal("a production server fetched an http loopback document")
	}
}

func TestFetchReportsNetworkFailure(t *testing.T) {
	t.Parallel()

	server := newDocumentServer(t, documentOptions{body: "{}"})
	clientID := server.URL + "/client.json"
	server.Close()

	_, err := NewGateway("test").Fetch(context.Background(), clientID)
	if err == nil {
		t.Fatal("Fetch of a closed server succeeded")
	}
	if errors.Is(err, domainoauth.ErrInvalidClientDocument) || errors.Is(err, domainoauth.ErrInvalidClientID) {
		t.Fatalf("Fetch err = %v, want the transport failure itself", err)
	}
}
