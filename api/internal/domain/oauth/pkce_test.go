package oauth

import (
	"crypto/sha256"
	"encoding/base64"
	"strings"
	"testing"
)

// pkceChallenge is the S256 challenge the RFC 7636 appendix B example verifier
// produces.
func pkceChallenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func TestVerifyPKCE(t *testing.T) {
	t.Parallel()

	verifier := "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
	if challenge := pkceChallenge(verifier); challenge != "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM" {
		t.Fatalf("challenge = %q, want the RFC 7636 appendix B value", challenge)
	}

	tests := []struct {
		name      string
		verifier  string
		challenge string
		want      bool
	}{
		{name: "matching verifier", verifier: verifier, challenge: pkceChallenge(verifier), want: true},
		{name: "wrong verifier", verifier: strings.Repeat("a", 43), challenge: pkceChallenge(verifier), want: false},
		{name: "short verifier", verifier: "too-short", challenge: pkceChallenge(verifier), want: false},
		{name: "plain challenge", verifier: verifier, challenge: verifier, want: false},
		{name: "empty challenge", verifier: verifier, challenge: "", want: false},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			if got := VerifyPKCE(test.verifier, test.challenge); got != test.want {
				t.Fatalf("VerifyPKCE(%q, %q) = %v, want %v", test.verifier, test.challenge, got, test.want)
			}
		})
	}
}

func TestValidateCodeChallenge(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name      string
		challenge string
		want      bool
	}{
		{name: "s256", challenge: pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), want: true},
		{name: "too short", challenge: "abc", want: false},
		{name: "padded base64", challenge: pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk") + "=", want: false},
		{name: "plain text", challenge: strings.Repeat("a", 43), want: true},
		{name: "illegal rune", challenge: strings.Repeat("a", 42) + "!", want: false},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			err := ValidateCodeChallenge(test.challenge)
			if got := err == nil; got != test.want {
				t.Fatalf("ValidateCodeChallenge(%q) err = %v, want ok = %v", test.challenge, err, test.want)
			}
		})
	}
}
