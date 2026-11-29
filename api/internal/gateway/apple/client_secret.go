package apple

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"strings"
	"time"
)

// clientSecretTTL is how long a signed client secret stays valid. Apple caps it
// at six months; the exchange mints a fresh one per request, so it only has to
// outlive that request.
const clientSecretTTL = 5 * time.Minute

type clientSecretHeader struct {
	Algorithm string `json:"alg"`
	KeyID     string `json:"kid"`
	Type      string `json:"typ"`
}

type clientSecretClaims struct {
	Audience  string `json:"aud"`
	ExpiresAt int64  `json:"exp"`
	IssuedAt  int64  `json:"iat"`
	Issuer    string `json:"iss"`
	Subject   string `json:"sub"`
}

// parsePrivateKey reads the .p8 key Apple issues: a PEM-wrapped PKCS#8 EC key on
// the P-256 curve.
func parsePrivateKey(pemValue string) (*ecdsa.PrivateKey, error) {
	trimmed := strings.TrimSpace(pemValue)
	if trimmed == "" {
		return nil, errors.New("empty apple private key")
	}

	block, _ := pem.Decode([]byte(trimmed))
	if block == nil {
		return nil, errors.New("apple private key is not PEM")
	}

	parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, fmt.Errorf("parse PKCS#8 private key: %w", err)
	}

	key, ok := parsed.(*ecdsa.PrivateKey)
	if !ok || key.Curve != elliptic.P256() {
		return nil, errors.New("apple private key is not an EC P-256 key")
	}

	return key, nil
}

// clientSecret signs the ES256 JWT Apple wants as client_secret on the token and
// revoke endpoints.
func (c *Client) clientSecret(clientID string) (string, error) {
	if c.privateKey == nil || c.keyID == "" || c.teamID == "" {
		return "", ErrUnconfigured
	}

	now := c.now()
	header, err := json.Marshal(clientSecretHeader{Algorithm: "ES256", KeyID: c.keyID, Type: "JWT"})
	if err != nil {
		return "", fmt.Errorf("marshal apple client secret header: %w", err)
	}
	claims, err := json.Marshal(clientSecretClaims{
		Audience:  c.baseURL,
		ExpiresAt: now.Add(clientSecretTTL).Unix(),
		IssuedAt:  now.Unix(),
		Issuer:    c.teamID,
		Subject:   clientID,
	})
	if err != nil {
		return "", fmt.Errorf("marshal apple client secret claims: %w", err)
	}

	signingInput := base64.RawURLEncoding.EncodeToString(header) + "." + base64.RawURLEncoding.EncodeToString(claims)
	digest := sha256.Sum256([]byte(signingInput))

	r, s, err := ecdsa.Sign(rand.Reader, c.privateKey, digest[:])
	if err != nil {
		return "", fmt.Errorf("sign apple client secret: %w", err)
	}

	// JWS stores the two halves of an ECDSA signature as fixed-width integers.
	signature := make([]byte, 2*32)
	r.FillBytes(signature[:32])
	s.FillBytes(signature[32:])

	return signingInput + "." + base64.RawURLEncoding.EncodeToString(signature), nil
}
