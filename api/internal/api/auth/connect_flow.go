package auth

import (
	"context"
	"errors"

	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	signinmethodservice "github.com/pl3lee/chipin/api/internal/service/signinmethod"
)

// The connect result travels to the client as one word: connected, or the key of
// the refusal. A client shows the key in its own words and never needs a token.
const (
	connectResultConnected        = "connected"
	connectResultFailed           = "connect_failed"
	connectResultExpired          = "connect_expired"
	connectResultIdentityInUse    = "identity_in_use"
	connectResultAlreadyConnected = "already_connected"
	connectResultNotAvailable     = "not_available"
)

// connectStart is one connect flow ready to be sent to a provider: the intent it
// finishes travels in the OAuth state, never in the provider's own parameters.
type connectStart struct {
	intent connectRequest
}

// connectSession finishes a browser connect: it consumes the intent the callback
// names, then adds what the provider proved to the person in that intent.
type connectSession interface {
	ConsumeConnect(ctx context.Context, input signinmethodservice.ConsumeConnectInput) (signinmethodservice.ConsumeConnectOutput, error)
	Connect(ctx context.Context, input signinmethodservice.ConnectInput) (signinmethodservice.ConnectOutput, error)
}

// connectResultURL is where a connect round trip ends: the app that started it,
// or the web app's Settings screen. Both read the result and nothing else.
func connectResultURL(connect connectRequest, result string) string {
	if connect.appRedirect == "" {
		return appendRedirectQuery("/app/settings", "connect", result)
	}

	target := appendRedirectQuery(connect.appRedirect, "connect", result)
	if connect.appState != "" {
		target = appendRedirectQuery(target, "state", connect.appState)
	}

	return target
}

// consumeConnect takes the intent before the provider is called, so a callback
// whose intent expired, was used, or names another provider never reaches the
// provider and connects nothing.
func consumeConnect(ctx context.Context, session connectSession, connect connectRequest, provider domainidentity.Provider) (domainidentity.ConnectIntent, string) {
	if session == nil {
		return domainidentity.ConnectIntent{}, connectResultURL(connect, connectResultFailed)
	}

	intent, err := session.ConsumeConnect(ctx, signinmethodservice.ConsumeConnectInput{
		IntentID: connect.intentID,
		Provider: provider,
	})
	if err != nil {
		return domainidentity.ConnectIntent{}, connectResultURL(connect, connectErrorResult(err))
	}

	return intent.Intent, ""
}

// finishConnect adds the identity the provider proved to the person the intent
// named. The intent, not the browser, decides who gains it.
func finishConnect(ctx context.Context, session connectSession, intent domainidentity.ConnectIntent, connect connectRequest, proven domainidentity.Identity) string {
	if session == nil {
		return connectResultURL(connect, connectResultFailed)
	}

	if _, err := session.Connect(ctx, signinmethodservice.ConnectInput{
		UserID:   intent.UserID,
		Identity: proven,
	}); err != nil {
		return connectResultURL(connect, connectErrorResult(err))
	}

	return connectResultURL(connect, connectResultConnected)
}

// connectErrorResult names the refusal a client shows in plain words.
func connectErrorResult(err error) string {
	switch {
	case errors.Is(err, domainidentity.ErrConnectIntentNotFound):
		return connectResultExpired
	case errors.Is(err, domainidentity.ErrIdentityInUse):
		return connectResultIdentityInUse
	case errors.Is(err, domainidentity.ErrAlreadyConnected):
		return connectResultAlreadyConnected
	case errors.Is(err, domainidentity.ErrSignInMethodsNotAvailable):
		return connectResultNotAvailable
	default:
		return connectResultFailed
	}
}

// googleConnectIdentity is the identity a finished Google connect adds: the
// subject, the address Google proved, and nothing that could rename the person.
func googleConnectIdentity(proven googleIdentity) domainidentity.Identity {
	return domainidentity.Identity{
		Provider:           domainidentity.ProviderGoogle,
		Subject:            proven.Subject,
		Email:              proven.Email,
		EmailVerified:      proven.EmailVerified,
		EmailAuthoritative: proven.EmailAuthoritative,
	}
}

// appleConnectIdentity is the identity a finished Apple connect adds. The address
// Apple hid stays recorded as private, exactly as a sign-in records it.
func appleConnectIdentity(proven applegateway.Identity) domainidentity.Identity {
	return domainidentity.Identity{
		Provider:           domainidentity.ProviderApple,
		Subject:            proven.Subject,
		ClientID:           proven.ClientID,
		Email:              proven.Email,
		EmailVerified:      proven.EmailVerified,
		EmailAuthoritative: proven.EmailVerified && !proven.IsPrivateEmail,
		IsPrivateEmail:     proven.IsPrivateEmail || domainidentity.IsPrivateRelayEmail(proven.Email),
		RefreshToken:       proven.RefreshToken,
	}
}

func newConnectRequest(intent domainidentity.ConnectIntent) connectRequest {
	return connectRequest{
		intentID:    intent.ID,
		provider:    intent.Provider,
		appRedirect: intent.AppRedirect,
		appState:    intent.AppState,
	}
}
