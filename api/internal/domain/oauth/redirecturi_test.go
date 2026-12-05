package oauth

import (
	"errors"
	"testing"

	"github.com/google/go-cmp/cmp"
)

func TestValidateRedirectURI(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		uri  string
		want bool
	}{
		{name: "https absolute", uri: "https://app.example.com/callback", want: true},
		{name: "https with query", uri: "https://app.example.com/cb?x=1", want: true},
		{name: "loopback localhost", uri: "http://localhost:1456/callback", want: true},
		{name: "loopback ipv4", uri: "http://127.0.0.1:1456/callback", want: true},
		{name: "loopback ipv6", uri: "http://[::1]:1456/callback", want: true},
		{name: "private use scheme", uri: "cursor://anysphere.cursor/callback", want: true},
		{name: "https without host", uri: "https:///callback", want: false},
		{name: "plain http elsewhere", uri: "http://app.example.com/callback", want: false},
		{name: "http loopback with fragment", uri: "http://localhost/cb#token", want: false},
		{name: "javascript", uri: "javascript:alert(1)", want: false},
		{name: "data", uri: "data:text/html,x", want: false},
		{name: "file", uri: "file:///tmp/x", want: false},
		{name: "vbscript", uri: "vbscript:msgbox", want: false},
		{name: "blob", uri: "blob:https://example.com/x", want: false},
		{name: "about", uri: "about:blank", want: false},
		{name: "no scheme", uri: "app.example.com/callback", want: false},
		{name: "empty", uri: "", want: false},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			err := ValidateRedirectURI(test.uri)
			if got := err == nil; got != test.want {
				t.Fatalf("ValidateRedirectURI(%q) err = %v, want ok = %v", test.uri, err, test.want)
			}
			if !test.want && !errors.Is(err, ErrInvalidRedirectURI) {
				t.Fatalf("ValidateRedirectURI(%q) = %v, want ErrInvalidRedirectURI", test.uri, err)
			}
		})
	}
}

func TestRedirectURIMatches(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		registered []string
		requested  string
		want       bool
	}{
		{
			name:       "https exact",
			registered: []string{"https://app.example.com/callback"},
			requested:  "https://app.example.com/callback",
			want:       true,
		},
		{
			name:       "https different path",
			registered: []string{"https://app.example.com/callback"},
			requested:  "https://app.example.com/elsewhere",
			want:       false,
		},
		{
			name:       "https different port",
			registered: []string{"https://app.example.com:8443/callback"},
			requested:  "https://app.example.com/callback",
			want:       false,
		},
		{
			name:       "loopback any port",
			registered: []string{"http://127.0.0.1/callback"},
			requested:  "http://127.0.0.1:53812/callback",
			want:       true,
		},
		{
			name:       "loopback registered with port, requested without",
			registered: []string{"http://localhost:1456/cb"},
			requested:  "http://localhost/cb",
			want:       true,
		},
		{
			name:       "loopback different path",
			registered: []string{"http://localhost/cb"},
			requested:  "http://localhost/other",
			want:       false,
		},
		{
			name:       "loopback different host name",
			registered: []string{"http://localhost/cb"},
			requested:  "http://127.0.0.1/cb",
			want:       false,
		},
		{
			name:       "custom scheme exact",
			registered: []string{"cursor://anysphere.cursor/callback"},
			requested:  "cursor://anysphere.cursor/callback",
			want:       true,
		},
		{
			name:       "custom scheme different path",
			registered: []string{"cursor://anysphere.cursor/callback"},
			requested:  "cursor://anysphere.cursor/other",
			want:       false,
		},
		{
			name:       "no registered uri",
			registered: nil,
			requested:  "https://app.example.com/callback",
			want:       false,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			if diff := cmp.Diff(test.want, RedirectURIMatches(test.registered, test.requested)); diff != "" {
				t.Fatalf("RedirectURIMatches mismatch (-want +got):\n%s", diff)
			}
		})
	}
}
