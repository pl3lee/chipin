package apple

import "errors"

var (
	// ErrUnconfigured refuses a Sign in with Apple step on a server without
	// credentials.
	ErrUnconfigured = errors.New("apple sign-in not configured")
	// ErrMalformedToken rejects an identity token that is not a signed JWT.
	ErrMalformedToken = errors.New("malformed apple identity token")
	// ErrInvalidSignature rejects an identity token signed by nobody Apple
	// publishes.
	ErrInvalidSignature = errors.New("invalid apple identity token signature")
	// ErrUnknownKeyID rejects an identity token whose signing key Apple does not
	// publish.
	ErrUnknownKeyID = errors.New("unknown apple signing key")
	// ErrInvalidIssuer rejects an identity token that Apple did not issue.
	ErrInvalidIssuer = errors.New("invalid apple identity token issuer")
	// ErrInvalidAudience rejects an identity token minted for another Apple
	// client.
	ErrInvalidAudience = errors.New("invalid apple identity token audience")
	// ErrExpiredToken rejects an identity token outside its lifetime.
	ErrExpiredToken = errors.New("expired apple identity token")
	// ErrInvalidNonce rejects an identity token that does not carry the nonce of
	// this sign-in.
	ErrInvalidNonce = errors.New("invalid apple identity token nonce")
	// ErrIdentityMismatch rejects an authorization code whose own identity token
	// names a different Apple account than the credential proved.
	ErrIdentityMismatch = errors.New("apple authorization code belongs to another identity")
	// ErrMissingNonce refuses a sign-in that presents no nonce to check.
	ErrMissingNonce = errors.New("missing apple sign-in nonce")
	// ErrInvalidGrant rejects an authorization code Apple refused: it was empty,
	// expired, already used, or issued to another authorization.
	ErrInvalidGrant = errors.New("apple authorization code refused")
	// ErrProviderFailure reports an error response from Apple.
	ErrProviderFailure = errors.New("apple sign-in provider failed")
)
