package oauth

import (
	"crypto/rand"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/pl3lee/chipin/api/internal/token"
)

const (
	// AccessTokenPrefix and RefreshTokenPrefix mark the two bearer secrets so a
	// request can be routed to the right lookup without a database round trip.
	AccessTokenPrefix  = "cia_"
	RefreshTokenPrefix = "cir_"
	// ClientIDPrefix marks a client the server registered itself.
	ClientIDPrefix = "cic_"

	clientIDRandomLength = 32

	// AuthorizationRequestTTL is how long the consent page may sit open.
	AuthorizationRequestTTL = 10 * time.Minute
	// AuthorizationCodeTTL is how long the client has to exchange the code.
	AuthorizationCodeTTL = 10 * time.Minute
	// DeviceCodeTTL is how long the person has to enter the device's code.
	DeviceCodeTTL = 10 * time.Minute
	// DevicePollInterval is the first interval a polling client must honour.
	DevicePollInterval = 5 * time.Second
	// SlowDownStep is how much the interval grows each time a client polls early.
	SlowDownStep = 5 * time.Second

	userCodeLength   = 8
	userCodeAlphabet = "BCDFGHJKLMNPQRSTVWXZ"
)

var base62Alphabet = []byte("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")

// NewClientID mints the id of a dynamically registered client.
func NewClientID() (string, error) {
	var builder strings.Builder
	builder.Grow(len(ClientIDPrefix) + clientIDRandomLength)
	builder.WriteString(ClientIDPrefix)

	for range clientIDRandomLength {
		index, err := rand.Int(rand.Reader, big.NewInt(int64(len(base62Alphabet))))
		if err != nil {
			return "", fmt.Errorf("generate client id: %w", err)
		}
		builder.WriteByte(base62Alphabet[index.Int64()])
	}

	return builder.String(), nil
}

// NewAuthorizationCode mints the code an approved request hands back.
func NewAuthorizationCode() (token.Secret, error) {
	return token.New()
}

// NewDeviceCode mints the secret a browserless client polls with.
func NewDeviceCode() (token.Secret, error) {
	return token.New()
}

// NewAccessToken mints a cia_ access token.
func NewAccessToken() (token.Secret, error) {
	return token.NewWithPrefix(AccessTokenPrefix)
}

// NewRefreshToken mints a cir_ refresh token.
func NewRefreshToken() (token.Secret, error) {
	return token.NewWithPrefix(RefreshTokenPrefix)
}

// NewUserCode mints the short code the person types on the /device page. The
// alphabet drops every vowel so a code cannot spell a word, and the 8 characters
// give it enough room that the 10-minute window is what protects it.
func NewUserCode() (string, error) {
	var builder strings.Builder
	builder.Grow(userCodeLength + 1)

	for index := range userCodeLength {
		if index == userCodeLength/2 {
			builder.WriteByte('-')
		}

		position, err := rand.Int(rand.Reader, big.NewInt(int64(len(userCodeAlphabet))))
		if err != nil {
			return "", fmt.Errorf("generate user code: %w", err)
		}
		builder.WriteByte(userCodeAlphabet[position.Int64()])
	}

	return builder.String(), nil
}

// NormalizeUserCode is the comparison form of a typed code: uppercase, without
// the spaces and dashes people add when they copy one.
func NormalizeUserCode(value string) string {
	densified := strings.Map(func(r rune) rune {
		switch r {
		case ' ', '-':
			return -1
		default:
			return r
		}
	}, strings.ToUpper(strings.TrimSpace(value)))

	return densified
}

// DisplayUserCode is the form a person reads off a screen and types into the
// device page: the normalized code with its dash after the first four
// characters. A stored code is normalized, so a view formats it with this.
func DisplayUserCode(value string) string {
	normalized := NormalizeUserCode(value)
	if len(normalized) != userCodeLength {
		return normalized
	}

	return normalized[:userCodeLength/2] + "-" + normalized[userCodeLength/2:]
}

// IsValidUserCode reports whether a typed code has the shape ChipIn mints.
func IsValidUserCode(value string) bool {
	normalized := NormalizeUserCode(value)
	if len(normalized) != userCodeLength {
		return false
	}

	for _, r := range normalized {
		if !strings.ContainsRune(userCodeAlphabet, r) {
			return false
		}
	}

	return true
}

// Hash is how the store holds a code or a token: SHA-256, never the secret.
func Hash(value string) string {
	return token.Hash(value)
}

// IsAccessToken reports whether a bearer value is a ChipIn access token.
func IsAccessToken(value string) bool {
	return strings.HasPrefix(value, AccessTokenPrefix)
}

// IsRefreshToken reports whether a value is a ChipIn refresh token.
func IsRefreshToken(value string) bool {
	return strings.HasPrefix(value, RefreshTokenPrefix)
}
