// Package applefake is a fake Apple identity service: it publishes signing keys,
// mints identity tokens for authorization codes, and records revocations, so
// tests can drive Sign in with Apple without Apple.
package applefake

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// Identity is the claim set a test wants an identity token to assert.
type Identity struct {
	Audience           string
	Email              string
	KeyID              string
	EmailVerified      bool
	ExpiresAt          time.Time
	Issuer             string
	Nonce              string
	PrivateRelay       bool
	SignWithForeignKey bool
	Subject            string
}

// TokenRequest is one authorization-code exchange the fake received.
type TokenRequest struct {
	ClientID     string
	ClientSecret string
	Code         string
	RedirectURI  string
}

// Revocation is one refresh token the fake was asked to revoke.
type Revocation struct {
	ClientID     string
	ClientSecret string
	Token        string
	TokenType    string
}

// Options names the Apple clients a test's server is configured with.
type Options struct {
	BundleID   string
	ServicesID string
}

// Server is a running fake Apple identity service.
type Server struct {
	// ClientSecretError rejects every client secret, as an operator typo would.
	ClientSecretError bool
	// URL is the fake's origin, which the server under test uses as its Apple
	// base URL and expects as the identity token issuer.
	URL string

	clientSecretKey *ecdsa.PublicKey
	codes           map[string]Identity
	foreignKey      *rsa.PrivateKey
	mu              sync.Mutex
	options         Options
	revocations     []Revocation
	signingKey      *rsa.PrivateKey
	signingKeyID    string
	tokenRequests   []TokenRequest
	unsupportedKey  bool
}

// New starts a fake Apple identity service and returns it with the PEM-encoded
// P-256 private key its client secrets must be signed with.
func New(t *testing.T, options Options) (*Server, string) {
	t.Helper()

	signingKey, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate signing key: %v", err)
	}
	foreignKey, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate foreign key: %v", err)
	}
	clientSecretKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatalf("generate client secret key: %v", err)
	}

	server := &Server{
		clientSecretKey: &clientSecretKey.PublicKey,
		codes:           make(map[string]Identity),
		foreignKey:      foreignKey,
		options:         options,
		signingKey:      signingKey,
		signingKeyID:    "apple-signing-key-1",
	}

	handler := http.NewServeMux()
	handler.HandleFunc("GET /auth/keys", server.serveKeys)
	handler.HandleFunc("POST /auth/token", server.serveToken)
	handler.HandleFunc("POST /auth/revoke", server.serveRevoke)

	running := httptest.NewServer(handler)
	t.Cleanup(running.Close)
	server.URL = running.URL

	return server, privateKeyPEM(t, clientSecretKey)
}

// RotateKeys replaces the signing key the fake publishes, as Apple does when it
// rolls its keys.
func (s *Server) RotateKeys(t *testing.T) {
	t.Helper()

	signingKey, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate signing key: %v", err)
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	s.signingKey = signingKey
	s.signingKeyID = fmt.Sprintf("apple-signing-key-%d", time.Now().UnixNano())
}

// PublishUnsupportedKey lists a key this client cannot verify with next to
// Apple's RSA key, as a provider that signs with more than one key type would.
func (s *Server) PublishUnsupportedKey(t *testing.T) {
	t.Helper()

	s.mu.Lock()
	defer s.mu.Unlock()

	s.unsupportedKey = true
}

// ExpectCode makes the token endpoint answer this code with an identity token
// for the identity, minted for whichever client exchanges it.
func (s *Server) ExpectCode(code string, identity Identity) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.codes[code] = identity
}

// IdentityToken mints an identity token the way Apple would, for tests that hand
// the token to the server directly instead of going through the code exchange.
func (s *Server) IdentityToken(identity Identity) string {
	token, err := s.mint(identity, "")
	if err != nil {
		panic(err)
	}

	return token
}

// TokenRequests lists the authorization-code exchanges the fake received.
func (s *Server) TokenRequests() []TokenRequest {
	s.mu.Lock()
	defer s.mu.Unlock()

	return append([]TokenRequest(nil), s.tokenRequests...)
}

// Revocations lists the refresh tokens the fake was asked to revoke.
func (s *Server) Revocations() []Revocation {
	s.mu.Lock()
	defer s.mu.Unlock()

	return append([]Revocation(nil), s.revocations...)
}

func (s *Server) serveKeys(writer http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	publicKey := s.signingKey.PublicKey
	signingKeyID := s.signingKeyID
	unsupportedKey := s.unsupportedKey
	s.mu.Unlock()

	keys := []map[string]string{{
		"alg": "RS256",
		"e":   encodeInt(big.NewInt(int64(publicKey.E))),
		"kid": signingKeyID,
		"kty": "RSA",
		"n":   encodeInt(publicKey.N),
		"use": "sig",
	}}
	if unsupportedKey {
		keys = append(keys, map[string]string{
			"alg": "ES256",
			"crv": "P-256",
			"kid": "apple-signing-key-ec",
			"kty": "EC",
			"use": "sig",
			"x":   "f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU",
			"y":   "x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0",
		})
	}

	body := map[string]any{"keys": keys}

	writer.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(writer).Encode(body)
}

func (s *Server) serveToken(writer http.ResponseWriter, request *http.Request) {
	if err := request.ParseForm(); err != nil {
		http.Error(writer, "bad form", http.StatusBadRequest)
		return
	}

	tokenRequest := TokenRequest{
		ClientID:     request.PostForm.Get("client_id"),
		ClientSecret: request.PostForm.Get("client_secret"),
		Code:         request.PostForm.Get("code"),
		RedirectURI:  request.PostForm.Get("redirect_uri"),
	}

	s.mu.Lock()
	s.tokenRequests = append(s.tokenRequests, tokenRequest)
	identity, known := s.codes[tokenRequest.Code]
	s.mu.Unlock()

	secretErr := s.checkClientSecret(tokenRequest)
	if secretErr != nil || s.ClientSecretError {
		writeError(writer, "invalid_client")
		return
	}
	if !known {
		writeError(writer, "invalid_grant")
		return
	}

	token, err := s.mint(identity, tokenRequest.ClientID)
	if err != nil {
		http.Error(writer, err.Error(), http.StatusInternalServerError)
		return
	}

	writer.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(writer).Encode(map[string]any{
		"access_token":  "access-token",
		"id_token":      token,
		"refresh_token": "refresh-" + identity.Subject,
		"token_type":    "Bearer",
	})
}

func (s *Server) serveRevoke(writer http.ResponseWriter, request *http.Request) {
	if err := request.ParseForm(); err != nil {
		http.Error(writer, "bad form", http.StatusBadRequest)
		return
	}

	revocation := Revocation{
		ClientID:     request.PostForm.Get("client_id"),
		ClientSecret: request.PostForm.Get("client_secret"),
		Token:        request.PostForm.Get("token"),
		TokenType:    request.PostForm.Get("token_type_hint"),
	}

	if err := s.checkClientSecret(TokenRequest{ClientID: revocation.ClientID, ClientSecret: revocation.ClientSecret}); err != nil || s.ClientSecretError {
		writeError(writer, "invalid_client")
		return
	}

	s.mu.Lock()
	s.revocations = append(s.revocations, revocation)
	s.mu.Unlock()

	writer.WriteHeader(http.StatusOK)
}

type clientSecretHeader struct {
	Algorithm string `json:"alg"`
	KeyID     string `json:"kid"`
}

type clientSecretClaims struct {
	Audience  string `json:"aud"`
	Issuer    string `json:"iss"`
	Subject   string `json:"sub"`
	ExpiresAt int64  `json:"exp"`
}

// checkClientSecret proves the server signed its client secret with the key it
// was given, which is what Apple does before it trusts a token request.
func (s *Server) checkClientSecret(tokenRequest TokenRequest) error {
	parts := strings.Split(tokenRequest.ClientSecret, ".")
	if len(parts) != 3 {
		return fmt.Errorf("client secret is not a JWT")
	}

	signature, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return fmt.Errorf("decode client secret signature: %w", err)
	}
	if len(signature) != 64 {
		return fmt.Errorf("client secret signature is not ES256")
	}

	digest := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	if !ecdsa.Verify(s.clientSecretKey, digest[:], new(big.Int).SetBytes(signature[:32]), new(big.Int).SetBytes(signature[32:])) {
		return fmt.Errorf("client secret is not signed by the Apple key")
	}

	headerBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return fmt.Errorf("decode client secret header: %w", err)
	}
	var header clientSecretHeader
	if err := json.Unmarshal(headerBytes, &header); err != nil {
		return fmt.Errorf("decode client secret header: %w", err)
	}
	if header.Algorithm != "ES256" || header.KeyID == "" {
		return fmt.Errorf("client secret header is not ES256 with a key id")
	}

	claimBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return fmt.Errorf("decode client secret claims: %w", err)
	}
	var claims clientSecretClaims
	if err := json.Unmarshal(claimBytes, &claims); err != nil {
		return fmt.Errorf("decode client secret claims: %w", err)
	}
	if claims.Issuer == "" || claims.Subject != tokenRequest.ClientID || claims.Audience != s.URL {
		return fmt.Errorf("client secret claims do not match the request")
	}
	if claims.ExpiresAt <= time.Now().Unix() {
		return fmt.Errorf("client secret is expired")
	}

	return nil
}

func (s *Server) mint(identity Identity, audience string) (string, error) {
	issuer := identity.Issuer
	if issuer == "" {
		issuer = s.URL
	}
	if audience == "" {
		audience = s.options.BundleID
	}
	if identity.Audience != "" {
		audience = identity.Audience
	}
	expiresAt := identity.ExpiresAt
	if expiresAt.IsZero() {
		expiresAt = time.Now().Add(5 * time.Minute)
	}

	claims := map[string]any{
		"aud": audience,
		"exp": expiresAt.Unix(),
		"iat": time.Now().Add(-time.Minute).Unix(),
		"iss": issuer,
		"sub": identity.Subject,
	}
	if identity.Nonce != "" {
		claims["nonce"] = identity.Nonce
	}
	if identity.Email != "" {
		claims["email"] = identity.Email
		claims["email_verified"] = identity.EmailVerified
	}
	if identity.PrivateRelay {
		claims["is_private_email"] = "true"
	}

	signingKey := s.signingKey
	keyID := s.signingKeyID
	if identity.SignWithForeignKey {
		signingKey = s.foreignKey
	}
	if identity.KeyID != "" {
		keyID = identity.KeyID
	}

	return signJWT(claims, keyID, signingKey)
}

func signJWT(claims map[string]any, keyID string, key *rsa.PrivateKey) (string, error) {
	header, err := json.Marshal(map[string]string{"alg": "RS256", "kid": keyID, "typ": "JWT"})
	if err != nil {
		return "", err
	}
	payload, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}

	signingInput := base64.RawURLEncoding.EncodeToString(header) + "." + base64.RawURLEncoding.EncodeToString(payload)
	digest := sha256.Sum256([]byte(signingInput))
	signature, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, digest[:])
	if err != nil {
		return "", err
	}

	return signingInput + "." + base64.RawURLEncoding.EncodeToString(signature), nil
}

func encodeInt(value *big.Int) string {
	return base64.RawURLEncoding.EncodeToString(value.Bytes())
}

func writeError(writer http.ResponseWriter, code string) {
	writer.Header().Set("Content-Type", "application/json")
	writer.WriteHeader(http.StatusBadRequest)
	_ = json.NewEncoder(writer).Encode(map[string]string{"error": code})
}

func privateKeyPEM(t *testing.T, key *ecdsa.PrivateKey) string {
	t.Helper()

	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatalf("marshal private key: %v", err)
	}

	return string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
}
