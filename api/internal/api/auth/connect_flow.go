package auth

import (
	"context"
	"errors"
	"net/url"
	"strings"

	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	signinmethodservice "github.com/pl3lee/chipin/api/internal/service/signinmethod"
)

const (
	connectResultParam            = "connect"
	connectCodeParam              = "connect_code"
	connectResultFailed           = "connect_failed"
	connectResultExpired          = "connect_expired"
	connectResultIdentityInUse    = "identity_in_use"
	connectResultAlreadyConnected = "already_connected"
	connectResultNotAvailable     = "not_available"
)

// connectStart carries the intent in the OAuth state, never in the provider's own
// parameters.
type connectStart struct {
	intent connectRequest
}

// settingsBase is where a browser connect without an app redirect lands: the
// web app's Settings page on the web origin, because the callback answers on the
// API's origin.
func settingsBase(publicOrigin string, successRedirect string) string {
	base := strings.TrimRight(strings.TrimSpace(publicOrigin), "/")
	if base == "" {
		parsed, err := url.Parse(strings.TrimSpace(successRedirect))
		if err == nil && parsed.Scheme != "" && parsed.Host != "" {
			base = parsed.Scheme + "://" + parsed.Host
		}
	}
	if base == "" {
		return "/app/settings"
	}

	return base + "/app/settings"
}

type connectSession interface {
	ConsumeConnect(ctx context.Context, input signinmethodservice.ConsumeConnectInput) (signinmethodservice.ConsumeConnectOutput, error)
	HoldConnect(ctx context.Context, input signinmethodservice.HoldConnectInput) (signinmethodservice.HoldConnectOutput, error)
}

func connectResultURL(connect connectRequest, result string) string {
	return connectURL(connect, connectResultParam, result)
}

func connectCodeURL(connect connectRequest, code string) string {
	return connectURL(connect, connectCodeParam, code)
}

func connectURL(connect connectRequest, key string, value string) string {
	if connect.appRedirect == "" {
		target := connect.settingsBase
		if target == "" {
			target = "/app/settings"
		}
		return appendRedirectQuery(target, key, value)
	}

	target := appendRedirectQuery(connect.appRedirect, key, value)
	if connect.appState != "" {
		target = appendRedirectQuery(target, "state", connect.appState)
	}

	return target
}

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

// holdConnect answers the one-time code the person the intent names redeems from
// Settings. A browser callback cannot prove who is signed in.
func holdConnect(ctx context.Context, session connectSession, intent domainidentity.ConnectIntent, connect connectRequest, proven domainidentity.Identity) string {
	if session == nil {
		return connectResultURL(connect, connectResultFailed)
	}

	held, err := session.HoldConnect(ctx, signinmethodservice.HoldConnectInput{
		Intent:   intent,
		Identity: proven,
	})
	if err != nil {
		return connectResultURL(connect, connectErrorResult(err))
	}

	return connectCodeURL(connect, held.Code)
}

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

func googleConnectIdentity(proven googleIdentity) domainidentity.Identity {
	return domainidentity.Identity{
		Provider:           domainidentity.ProviderGoogle,
		Subject:            proven.Subject,
		Email:              proven.Email,
		EmailVerified:      proven.EmailVerified,
		EmailAuthoritative: proven.EmailAuthoritative,
	}
}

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
