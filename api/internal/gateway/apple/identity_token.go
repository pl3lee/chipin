package apple

import (
	"context"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"
)

// keyCacheTTL is how long Apple's published signing keys are trusted before a
// refresh. An unknown key id always triggers a refresh, so a rotation is picked
// up on the first token signed with the new key.
const keyCacheTTL = 15 * time.Minute

// HashNonce is the SHA-256 digest in hex that Apple puts in an app's identity
// token: the app hashes the nonce it keeps and sends the digest with the request.
func HashNonce(raw string) string {
	digest := sha256.Sum256([]byte(raw))

	return hex.EncodeToString(digest[:])
}

type identityTokenHeader struct {
	Algorithm string `json:"alg"`
	KeyID     string `json:"kid"`
}

// identityTokenClaims is the part of Apple's identity token this server reads.
// email_verified and is_private_email arrive as either a JSON boolean or the
// string "true", depending on the flow.
type identityTokenClaims struct {
	Audience       audience   `json:"aud"`
	Email          string     `json:"email"`
	EmailVerified  booleanish `json:"email_verified"`
	ExpiresAt      int64      `json:"exp"`
	IsPrivateEmail booleanish `json:"is_private_email"`
	IssuedAt       int64      `json:"iat"`
	Issuer         string     `json:"iss"`
	Nonce          string     `json:"nonce"`
	Subject        string     `json:"sub"`
}

type audience []string

func (a *audience) UnmarshalJSON(data []byte) error {
	var single string
	if err := json.Unmarshal(data, &single); err == nil {
		*a = audience{single}
		return nil
	}

	var many []string
	if err := json.Unmarshal(data, &many); err != nil {
		return fmt.Errorf("decode audience: %w", err)
	}
	*a = many

	return nil
}

func (a audience) contains(value string) bool {
	for _, candidate := range a {
		if candidate == value {
			return true
		}
	}

	return false
}

type booleanish bool

func (b *booleanish) UnmarshalJSON(data []byte) error {
	var value bool
	if err := json.Unmarshal(data, &value); err == nil {
		*b = booleanish(value)
		return nil
	}

	var text string
	if err := json.Unmarshal(data, &text); err != nil {
		return fmt.Errorf("decode boolean: %w", err)
	}
	*b = booleanish(strings.EqualFold(text, "true"))

	return nil
}

type jsonWebKey struct {
	Algorithm string `json:"alg"`
	Exponent  string `json:"e"`
	KeyID     string `json:"kid"`
	KeyType   string `json:"kty"`
	Modulus   string `json:"n"`
}

type jsonWebKeySet struct {
	Keys []jsonWebKey `json:"keys"`
}

type keyCache struct {
	fetchedAt time.Time
	keys      map[string]*rsa.PublicKey
	mu        sync.Mutex
}

func newKeyCache() *keyCache {
	return &keyCache{}
}

func (c *keyCache) get(keyID string, now time.Time) (*rsa.PublicKey, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()

	if len(c.keys) == 0 || now.Sub(c.fetchedAt) >= keyCacheTTL {
		return nil, false
	}

	key, ok := c.keys[keyID]

	return key, ok
}

func (c *keyCache) replace(keys map[string]*rsa.PublicKey, now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()

	c.fetchedAt = now
	c.keys = keys
}

// identityTokenExpectation is what a token must prove about this sign-in.
type identityTokenExpectation struct {
	// Audience is the Apple client the token was issued for.
	Audience string
	// Nonce is the value Apple bound to this sign-in: the raw nonce on the web
	// and the SHA-256 digest of the app's raw nonce on mobile.
	Nonce string
	// RequireNonce rejects a token without a nonce claim. Apple omits the claim
	// from the token it returns for a code exchange, so only the exchanged token
	// of the native flow may leave this off.
	RequireNonce bool
}

// verifyIdentityToken checks one identity token and returns its claims: the
// signature against Apple's published keys, then the issuer, the audience, the
// lifetime and the nonce of this sign-in.
func (c *Client) verifyIdentityToken(ctx context.Context, rawToken string, expectation identityTokenExpectation) (identityTokenClaims, error) {
	token, err := parseToken(rawToken)
	if err != nil {
		return identityTokenClaims{}, err
	}

	var tokenHeader identityTokenHeader
	if err := json.Unmarshal(token.header, &tokenHeader); err != nil {
		return identityTokenClaims{}, fmt.Errorf("%w: decode header: %w", ErrMalformedToken, err)
	}
	if tokenHeader.Algorithm != "RS256" || tokenHeader.KeyID == "" {
		return identityTokenClaims{}, fmt.Errorf("%w: unsupported algorithm %q", ErrMalformedToken, tokenHeader.Algorithm)
	}

	publicKey, err := c.publicKey(ctx, tokenHeader.KeyID)
	if err != nil {
		return identityTokenClaims{}, err
	}

	digest := sha256.Sum256(token.signingInput)
	if err := rsa.VerifyPKCS1v15(publicKey, crypto.SHA256, digest[:], token.signature); err != nil {
		return identityTokenClaims{}, fmt.Errorf("%w: %w", ErrInvalidSignature, err)
	}

	var claims identityTokenClaims
	if err := json.Unmarshal(token.payload, &claims); err != nil {
		return identityTokenClaims{}, fmt.Errorf("%w: decode claims: %w", ErrMalformedToken, err)
	}

	now := c.now().Unix()
	switch {
	case claims.Issuer != c.baseURL:
		return identityTokenClaims{}, fmt.Errorf("%w: %q", ErrInvalidIssuer, claims.Issuer)
	case !claims.Audience.contains(expectation.Audience):
		return identityTokenClaims{}, fmt.Errorf("%w: %q", ErrInvalidAudience, strings.Join(claims.Audience, ","))
	case claims.ExpiresAt <= now:
		return identityTokenClaims{}, fmt.Errorf("%w: expired at %s", ErrExpiredToken, time.Unix(claims.ExpiresAt, 0).UTC())
	case !nonceMatchesSignIn(claims.Nonce, expectation):
		return identityTokenClaims{}, ErrInvalidNonce
	case strings.TrimSpace(claims.Subject) == "":
		return identityTokenClaims{}, fmt.Errorf("%w: missing subject", ErrMalformedToken)
	}

	return claims, nil
}

// nonceMatchesSignIn accepts a token without a nonce claim only when the flow
// does not require one, and always rejects a claim that names another sign-in.
func nonceMatchesSignIn(claimNonce string, expectation identityTokenExpectation) bool {
	if claimNonce == "" {
		return !expectation.RequireNonce
	}

	return subtle.ConstantTimeCompare([]byte(claimNonce), []byte(expectation.Nonce)) == 1
}

// publicKey returns Apple's key with this id, refreshing the cache when the key
// is unknown because Apple may have rotated its set.
func (c *Client) publicKey(ctx context.Context, keyID string) (*rsa.PublicKey, error) {
	if key, ok := c.keys.get(keyID, c.now()); ok {
		return key, nil
	}

	if err := c.refreshKeys(ctx); err != nil {
		return nil, err
	}

	if key, ok := c.keys.get(keyID, c.now()); ok {
		return key, nil
	}

	return nil, fmt.Errorf("%w: %q", ErrUnknownKeyID, keyID)
}

func (c *Client) refreshKeys(ctx context.Context) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+"/auth/keys", nil)
	if err != nil {
		return fmt.Errorf("%w: build keys request: %w", ErrProviderFailure, err)
	}

	response, err := c.httpClient.Do(request)
	if err != nil {
		return fmt.Errorf("%w: fetch signing keys: %w", ErrProviderFailure, err)
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("%w: keys returned %s", ErrProviderFailure, response.Status)
	}

	var published jsonWebKeySet
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&published); err != nil {
		return fmt.Errorf("%w: decode signing keys: %w", ErrProviderFailure, err)
	}

	keys := make(map[string]*rsa.PublicKey, len(published.Keys))
	for _, key := range published.Keys {
		// Apple may publish a key of another type next to its RSA keys; this
		// client cannot verify with it, and one such key must not take the whole
		// set down with it.
		if key.KeyType != "RSA" {
			continue
		}

		parsed, parseErr := key.rsaPublicKey()
		if parseErr != nil {
			return parseErr
		}
		keys[key.KeyID] = parsed
	}
	c.keys.replace(keys, c.now())

	return nil
}

func (k jsonWebKey) rsaPublicKey() (*rsa.PublicKey, error) {
	if k.KeyType != "RSA" || k.KeyID == "" {
		return nil, fmt.Errorf("%w: unsupported key type %q", ErrProviderFailure, k.KeyType)
	}

	modulus, err := decodeBigInt(k.Modulus)
	if err != nil {
		return nil, err
	}
	exponent, err := decodeBigInt(k.Exponent)
	if err != nil {
		return nil, err
	}
	if !exponent.IsInt64() {
		return nil, fmt.Errorf("%w: unusable key exponent", ErrProviderFailure)
	}

	return &rsa.PublicKey{N: modulus, E: int(exponent.Int64())}, nil
}

func decodeBigInt(value string) (*big.Int, error) {
	decoded, err := base64.RawURLEncoding.DecodeString(value)
	if err != nil {
		return nil, fmt.Errorf("%w: decode key value: %w", ErrProviderFailure, err)
	}

	return new(big.Int).SetBytes(decoded), nil
}

type parsedToken struct {
	header       []byte
	payload      []byte
	signature    []byte
	signingInput []byte
}

func parseToken(rawToken string) (parsedToken, error) {
	parts := strings.Split(strings.TrimSpace(rawToken), ".")
	if len(parts) != 3 {
		return parsedToken{}, fmt.Errorf("%w: expected three segments", ErrMalformedToken)
	}

	decoded := make([][]byte, 0, len(parts))
	for _, part := range parts {
		value, err := base64.RawURLEncoding.DecodeString(part)
		if err != nil {
			return parsedToken{}, fmt.Errorf("%w: decode segment: %w", ErrMalformedToken, err)
		}
		decoded = append(decoded, value)
	}

	return parsedToken{
		header:       decoded[0],
		payload:      decoded[1],
		signature:    decoded[2],
		signingInput: []byte(parts[0] + "." + parts[1]),
	}, nil
}
