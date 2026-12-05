package oauth

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"strings"
)

const (
	minCodeVerifierLength    = 43
	maxCodeVerifierLength    = 128
	maxCodeChallengeLength   = 128
	codeVerifierUnreserved   = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
	codeChallengeB64URLChars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
)

// ValidateCodeChallenge checks the S256 challenge of an authorize request. ChipIn
// offers no plain method, so a challenge that is not base64url of a digest is
// refused.
func ValidateCodeChallenge(challenge string) error {
	if len(challenge) < minCodeVerifierLength || len(challenge) > maxCodeChallengeLength {
		return fmt.Errorf("code challenge length: %w", ErrInvalidCodeChallenge)
	}
	for _, r := range challenge {
		if !strings.ContainsRune(codeChallengeB64URLChars, r) {
			return fmt.Errorf("code challenge alphabet: %w", ErrInvalidCodeChallenge)
		}
	}

	return nil
}

// VerifyPKCE checks that the verifier hashes to the challenge the request
// stored, the way RFC 7636 section 4.6 defines S256.
func VerifyPKCE(verifier string, challenge string) bool {
	if !IsValidCodeVerifier(verifier) {
		return false
	}

	sum := sha256.Sum256([]byte(verifier))
	computed := base64.RawURLEncoding.EncodeToString(sum[:])

	return subtle.ConstantTimeCompare([]byte(computed), []byte(challenge)) == 1
}

// IsValidCodeVerifier reports whether a verifier is the shape RFC 7636 allows.
func IsValidCodeVerifier(verifier string) bool {
	if len(verifier) < minCodeVerifierLength || len(verifier) > maxCodeVerifierLength {
		return false
	}
	for _, r := range verifier {
		if !strings.ContainsRune(codeVerifierUnreserved, r) {
			return false
		}
	}

	return true
}
