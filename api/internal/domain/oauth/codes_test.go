package oauth

import (
	"strings"
	"testing"
)

func TestNormalizeUserCode(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		input string
		want  string
	}{
		{name: "display form", input: "BCDF-GHJK", want: "BCDFGHJK"},
		{name: "lowercase", input: "bcdf-ghjk", want: "BCDFGHJK"},
		{name: "spaces", input: " BCDF GHJK ", want: "BCDFGHJK"},
		{name: "mixed separators", input: "bcdf - ghjk", want: "BCDFGHJK"},
		{name: "already bare", input: "BCDFGHJK", want: "BCDFGHJK"},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			if got := NormalizeUserCode(test.input); got != test.want {
				t.Fatalf("NormalizeUserCode(%q) = %q, want %q", test.input, got, test.want)
			}
		})
	}
}

func TestIsValidUserCode(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		input string
		want  bool
	}{
		{name: "display form", input: "BCDF-GHJK", want: true},
		{name: "bare", input: "bcdfghjk", want: true},
		{name: "vowel is not in the alphabet", input: "BCDFGHJA", want: false},
		{name: "too short", input: "BCDF-GHJ", want: false},
		{name: "too long", input: "BCDF-GHJKX", want: false},
		{name: "digits", input: "BCDF-GHJ1", want: false},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			if got := IsValidUserCode(test.input); got != test.want {
				t.Fatalf("IsValidUserCode(%q) = %v, want %v", test.input, got, test.want)
			}
		})
	}
}

func TestNewUserCodeShape(t *testing.T) {
	t.Parallel()

	seen := make(map[string]struct{}, 32)
	for range 32 {
		code, err := NewUserCode()
		if err != nil {
			t.Fatalf("NewUserCode: %v", err)
		}
		if len(code) != userCodeLength+1 {
			t.Fatalf("NewUserCode() = %q, want 8 characters and one dash", code)
		}
		if !strings.Contains(code, "-") {
			t.Fatalf("NewUserCode() = %q, want a dash after four characters", code)
		}
		if !IsValidUserCode(code) {
			t.Fatalf("NewUserCode() = %q, which it then refuses", code)
		}
		seen[code] = struct{}{}
	}
	if len(seen) < 30 {
		t.Fatalf("NewUserCode() produced %d distinct codes in 32 draws", len(seen))
	}
}

func TestNewClientIDShape(t *testing.T) {
	t.Parallel()

	id, err := NewClientID()
	if err != nil {
		t.Fatalf("NewClientID: %v", err)
	}
	if !strings.HasPrefix(id, ClientIDPrefix) || len(id) != len(ClientIDPrefix)+clientIDRandomLength {
		t.Fatalf("NewClientID() = %q, want %q followed by %d base62 characters", id, ClientIDPrefix, clientIDRandomLength)
	}
	for _, r := range strings.TrimPrefix(id, ClientIDPrefix) {
		if !strings.ContainsRune(string(base62Alphabet), r) {
			t.Fatalf("NewClientID() = %q, which is not base62", id)
		}
	}
}

func TestTokenPrefixes(t *testing.T) {
	t.Parallel()

	access, err := NewAccessToken()
	if err != nil {
		t.Fatalf("NewAccessToken: %v", err)
	}
	if !IsAccessToken(access.Raw) || IsRefreshToken(access.Raw) {
		t.Fatalf("NewAccessToken() = %q, which is not recognised as an access token", access.Raw)
	}
	if len(strings.TrimPrefix(access.Raw, AccessTokenPrefix)) != 43 {
		t.Fatalf("NewAccessToken() = %q, want 43 base64url characters after the prefix", access.Raw)
	}
	if Hash(access.Raw) != access.Hash {
		t.Fatal("Hash must be the stored SHA-256 of the raw value")
	}

	refresh, err := NewRefreshToken()
	if err != nil {
		t.Fatalf("NewRefreshToken: %v", err)
	}
	if !IsRefreshToken(refresh.Raw) || IsAccessToken(refresh.Raw) {
		t.Fatalf("NewRefreshToken() = %q, which is not recognised as a refresh token", refresh.Raw)
	}

	code, err := NewAuthorizationCode()
	if err != nil {
		t.Fatalf("NewAuthorizationCode: %v", err)
	}
	if len(code.Raw) != 43 {
		t.Fatalf("NewAuthorizationCode() = %q, want 43 characters", code.Raw)
	}
}

func TestDisplayUserCode(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		input string
		want  string
	}{
		{name: "stored form", input: "BCDFGHJK", want: "BCDF-GHJK"},
		{name: "already displayed", input: "bcdf-ghjk", want: "BCDF-GHJK"},
		{name: "wrong length", input: "BCDF", want: "BCDF"},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			if got := DisplayUserCode(test.input); got != test.want {
				t.Fatalf("DisplayUserCode(%q) = %q, want %q", test.input, got, test.want)
			}
		})
	}

	code, err := NewUserCode()
	if err != nil {
		t.Fatalf("NewUserCode() error = %v", err)
	}
	if displayed := DisplayUserCode(NormalizeUserCode(code)); displayed != code {
		t.Fatalf("DisplayUserCode(NormalizeUserCode(%q)) = %q, want the minted %q", code, displayed, code)
	}
}
